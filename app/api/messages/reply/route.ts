import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getSmtpSettings } from "@/lib/app-config";
import { sendMail, textToHtml } from "@/lib/mail/send";
import { transitThread, recomputeCustomerStage } from "@/lib/transit";
import { STAGE } from "@/lib/stage";
import { absolutePath } from "@/lib/upload";

export const runtime = "nodejs";

const schema = z
  .object({
    customerId: z.number().int().positive(),
    text: z.string().max(20000).optional(),
    attachmentIds: z.array(z.number().int().positive()).max(5).optional(),
  })
  .refine((v) => Boolean(v.text?.trim()) || Boolean(v.attachmentIds?.length), {
    message: "正文和附件至少要有一个",
  });

/** 人工回复：发信 + 落库 + 状态回「等回复」 */
export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "参数不对" }, { status: 400 });
  }
  const { customerId } = parsed.data;
  const text = parsed.data.text?.trim() ?? "";

  // 待发送附件（刚上传、还没归属）
  const attachRows = parsed.data.attachmentIds?.length
    ? await prisma.attachment.findMany({
        where: {
          id: { in: parsed.data.attachmentIds },
          messageId: null,
          campaignId: null,
        },
      })
    : [];
  const attachments = attachRows.map((a) => ({
    filename: a.filename,
    path: absolutePath(a.storageKey),
  }));

  // 单封总大小上限 20MB，否则对方邮件服务器很可能拒收
  const totalSize = attachRows.reduce((n, a) => n + a.size, 0);
  if (totalSize > 20 * 1024 * 1024) {
    return NextResponse.json({ error: "附件合计超过 20MB，请减少或压缩" }, { status: 400 });
  }

  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) return NextResponse.json({ error: "客户不存在" }, { status: 404 });

  // 已退订/硬退的地址不再回信（承诺过不再打扰）
  const suppressed = await prisma.suppression.findUnique({ where: { email: customer.email } });
  if (suppressed) {
    return NextResponse.json(
      { error: "这个地址已退订/硬退，不能在系统里回复（先去设置页移除才可发）" },
      { status: 409 },
    );
  }

  // 已成交/已关闭的客户直接回信，会出现"信发出去了、库里建会话撞唯一键"的幽灵邮件
  if (customer.stage === STAGE.WON || customer.stage === STAGE.CLOSED) {
    return NextResponse.json(
      { error: "这个客户已成交/关闭，先把状态改回「待人工」再回复" },
      { status: 409 },
    );
  }

  let thread = await prisma.thread.findFirst({
    where: { customerId, closedAt: null },
    orderBy: { updatedAt: "desc" },
  });

  // 会话被关过（例如硬退）但客户还想聊：先重开，再发信
  if (!thread) {
    const existing = await prisma.thread.findUnique({ where: { customerId } });
    thread = existing
      ? await prisma.thread.update({
          where: { id: existing.id },
          data: { closedAt: null, reopened: true, stage: STAGE.HUMAN, waitingOn: "customer", handler: "human" },
        })
      : await prisma.thread.create({
          data: {
            customerId,
            subject: "Re: hello",
            threadKey: "re-hello",
            stage: STAGE.HUMAN,
            waitingOn: "customer",
            handler: "human",
            lastOutboundAt: new Date(),
          },
        });
  }

  const lastIn = await prisma.message.findFirst({
    where: { customerId, direction: "in" },
    orderBy: { createdAt: "desc" },
  });
  const lastOut = await prisma.message.findFirst({
    where: { customerId, direction: "out", status: "sent" },
    orderBy: { createdAt: "desc" },
  });

  const subject = thread.subject ?? lastIn?.subject ?? "Re: hello";
  const replySubject = /^re:/i.test(subject) ? subject : `Re: ${subject}`;
  const baseId = lastIn?.messageId ?? lastOut?.messageId;

  // 发信之前就先停掉 AI：避免"人正在发、AI 也发"双封
  const prevAiEnabled = thread.aiEnabled;
  let mailed = false;
  await prisma.thread.updateMany({
    where: { customerId, closedAt: null },
    data: { aiEnabled: false },
  });

  try {
    const { messageId } = await sendMail({
      to: customer.email,
      subject: replySubject,
      text,
      html: textToHtml(text),
      attachments,
      headers: baseId
        ? { "In-Reply-To": baseId, References: [lastOut?.messageId, baseId].filter(Boolean).join(" ") }
        : undefined,
    });
    mailed = true;

    await prisma.$transaction(async (tx) => {
      const threadId = thread.id;

      const sent = await tx.message.create({
        data: {
          customerId,
          threadId,
          direction: "out",
          subject: replySubject,
          bodyText: text,
          bodyHtml: textToHtml(text),
          fromAddr: getSmtpSettings()?.fromEmail ?? "",
          toAddr: customer.email,
          messageId,
          inReplyTo: baseId,
          isAi: false,
        },
      });

      if (attachRows.length) {
        await tx.attachment.updateMany({
          where: { id: { in: attachRows.map((a) => a.id) }, messageId: null, campaignId: null },
          data: { messageId: sent.id },
        });
      }

      await tx.thread.update({
        where: { id: threadId },
        data: { lastOutboundAt: new Date() },
      });
    });

    // 人回完 → 会话留在「待人工」；要不要交回 AI，由人手动点「AI 托管」
    try {
      await transitThread(prisma, thread.id, "human_reply", {
        reason: "human:reply",
        actor: "user",
      });
    } catch {
      // 信已经发出去了，状态没跟上不能反过来告诉用户"发送失败"
      console.error("[reply] 邮件已发出，但状态流转失败", thread.id);
    }

    await prisma.thread.updateMany({
      where: { customerId, closedAt: null },
      data: { aiNote: null, aiEnabled: false },
    });

    // 已经人工回复了，之前 AI 生成的草稿就过期了，标记掉避免误发
    await prisma.message
      .updateMany({ where: { customerId, status: "draft" }, data: { status: "discarded" } })
      .catch(() => {});

    return NextResponse.json({ sent: true, messageId });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);

    // 信已经发出去了：绝不能报"发送失败"，否则用户重试 → 客户收两封
    if (mailed) {
      console.error("[reply] 邮件已发出但落库失败", msg);
      return NextResponse.json({ sent: true, recorded: false, warning: msg });
    }

    // 没发出去：把 AI 开关恢复原样，别让会话"看起来托管、实际 AI 永久闭嘴"
    await prisma.thread
      .updateMany({
        where: { customerId, closedAt: null },
        data: { aiEnabled: prevAiEnabled },
      })
      .catch(() => {});

    return NextResponse.json({ error: msg || "发送失败" }, { status: 500 });
  }
}
