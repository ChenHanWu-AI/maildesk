import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { STAGE } from "@/lib/stage";
import { sanitizeEmailHtml } from "@/lib/markdown";

export const runtime = "nodejs";

const schema = z.object({
  name: z.string().min(1).max(120),
  subject: z.string().min(1).max(300),
  bodyText: z.string().max(20000).optional(),
  bodyHtml: z.string().max(100000).optional(),
  recipientIds: z.array(z.number().int().positive()).min(1).max(5000),
  attachmentIds: z.array(z.number().int().positive()).max(3).optional(),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "参数不对：需要名单、主题和正文" }, { status: 400 });
  }
  const { name, subject, recipientIds } = parsed.data;
  const bodyText = parsed.data.bodyText?.trim() || "";
  const bodyHtml = sanitizeEmailHtml(parsed.data.bodyHtml ?? "");
  if (!bodyHtml.trim() && !bodyText) {
    return NextResponse.json({ error: "正文不能为空" }, { status: 400 });
  }

  // 正文里的内嵌图片也算进总量：附件 + 内嵌图合计 ≤18MB
  const inlineIds = [...bodyHtml.matchAll(/cid:img-(\d+)@maildesk/g)].map((m) => Number(m[1]));
  const sizeIds = [...(parsed.data.attachmentIds ?? []), ...inlineIds];
  if (sizeIds.length) {
    const rows = await prisma.attachment.findMany({
      where: { id: { in: sizeIds } },
      select: { size: true },
    });
    const total = rows.reduce((n, r) => n + r.size, 0);
    if (total > 18 * 1024 * 1024) {
      return NextResponse.json(
        { error: "附件和内嵌图片合计超过 18MB，请压缩或分批发送" },
        { status: 400 },
      );
    }
  }

  // 服务端重新校验名单：只接受「空白」且不在抑制名单里的客户
  const [customers, suppressed] = await Promise.all([
    prisma.customer.findMany({
      where: { id: { in: recipientIds }, deletedAt: null },
      select: { id: true, email: true, stage: true, lastSentAt: true },
    }),
    prisma.suppression.findMany({ select: { email: true } }),
  ]);
  const suppressedSet = new Set(suppressed.map((s) => s.email));

  // 允许两种人：未发送的，和"已发送但还没回"的（再发一批跟进）
  const base = customers.filter(
    (c) => (c.stage === STAGE.BLANK || c.stage === STAGE.WAITING) && !suppressedSet.has(c.email),
  );

  // 已发送的，如果这期间已经回信了，就不能再算跟进对象
  const repliedIds = new Set<number>();
  const tooSoonIds = new Set<number>();
  for (const c of base.filter((x) => x.stage === STAGE.WAITING)) {
    const lastOut = await prisma.message.findFirst({
      where: { customerId: c.id, direction: "out", status: "sent" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const replied = await prisma.message.findFirst({
      where: {
        customerId: c.id,
        direction: "in",
        ...(lastOut ? { createdAt: { gt: lastOut.createdAt } } : {}),
      },
      select: { id: true },
    });
    if (replied) repliedIds.add(c.id);
    // 7 天冷却：服务端兜底，防止直接调接口给刚发过的人再发
    if (c.lastSentAt && Date.now() - c.lastSentAt.getTime() < 7 * 86_400_000) {
      tooSoonIds.add(c.id);
    }
  }

  const usable = base.filter((c) => !repliedIds.has(c.id) && !tooSoonIds.has(c.id));

  // 已经在别的未完成批次里排队的，不重复入队（否则两个批次会各发一封）
  const busy = await prisma.campaignRecipient.findMany({
    where: {
      customerId: { in: usable.map((c) => c.id) },
      campaign: { status: { in: ["draft", "sending", "paused"] } },
    },
    select: { customerId: true },
  });
  const busyIds = new Set(busy.map((b) => b.customerId));
  const finalList = usable.filter((c) => !busyIds.has(c.id));

  if (finalList.length === 0) {
    return NextResponse.json(
      { error: "选中的客户要么已回信、要么已在别的批次里排队，没有可以发的" },
      { status: 400 },
    );
  }

  const campaign = await prisma.campaign.create({
    data: {
      name,
      subject,
      bodyText,
      bodyHtml: bodyHtml || null,
      status: "draft",
      total: finalList.length,
      recipients: {
        createMany: {
          data: finalList.map((c) => ({ customerId: c.id, stageAtEnqueue: c.stage })),
        },
      },
    },
  });

  // 内嵌图片：没归属的直接挂；已属于别的批次的复制一份（同文件），
  // 并把正文里的 cid 改到新附件，避免把上一批的图抢走
  let finalHtml = bodyHtml;
  const cidMap = new Map<number, number>();
  for (const id of inlineIds) {
    const a = await prisma.attachment.findUnique({ where: { id } });
    if (!a) continue;
    if (!a.campaignId && !a.messageId) {
      await prisma.attachment.update({
        where: { id },
        data: { campaignId: campaign.id, cid: `img-${id}@maildesk` },
      });
      continue;
    }
    const copy = await prisma.attachment.create({
      data: {
        filename: a.filename,
        mime: a.mime,
        size: a.size,
        sha256: a.sha256,
        storageKey: a.storageKey,
        campaignId: campaign.id,
      },
    });
    await prisma.attachment.update({
      where: { id: copy.id },
      data: { cid: `img-${copy.id}@maildesk` },
    });
    cidMap.set(id, copy.id);
  }
  if (cidMap.size) {
    for (const [oldId, newId] of cidMap) {
      finalHtml = finalHtml.replaceAll(`cid:img-${oldId}@maildesk`, `cid:img-${newId}@maildesk`);
    }
    await prisma.campaign.update({ where: { id: campaign.id }, data: { bodyHtml: finalHtml } });
  }

  // 普通附件：没归属的直接挂；已被别的批次/消息用过的复制一份，不抢
  let linkedAttachments = 0;
  for (const id of parsed.data.attachmentIds ?? []) {
    const a = await prisma.attachment.findUnique({ where: { id } });
    if (!a) continue;
    if (!a.campaignId && !a.messageId) {
      await prisma.attachment.update({ where: { id }, data: { campaignId: campaign.id } });
    } else {
      await prisma.attachment.create({
        data: {
          filename: a.filename,
          mime: a.mime,
          size: a.size,
          sha256: a.sha256,
          storageKey: a.storageKey,
          campaignId: campaign.id,
        },
      });
    }
    linkedAttachments += 1;
  }

  return NextResponse.json({
    id: campaign.id,
    total: finalList.length,
    skipped: recipientIds.length - finalList.length,
    attachments: linkedAttachments,
  });
}
