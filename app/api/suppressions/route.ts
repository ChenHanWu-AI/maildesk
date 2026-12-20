import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const REASON_LABEL: Record<string, string> = {
  unsubscribe: "客户退订",
  hard_bounce: "硬退信",
  complaint: "投诉",
  manual: "手动加入",
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const reason = url.searchParams.get("reason")?.trim() ?? "";

  const where = {
    ...(q ? { email: { contains: q, mode: "insensitive" as const } } : {}),
    ...(reason ? { reason } : {}),
  };

  const [rows, grouped] = await Promise.all([
    prisma.suppression.findMany({ where, orderBy: { createdAt: "desc" }, take: 500 }),
    prisma.suppression.groupBy({ by: ["reason"], _count: { _all: true } }),
  ]);

  const emails = rows.map((r) => r.email);
  const customers = emails.length
    ? await prisma.customer.findMany({
        where: { email: { in: emails } },
        select: { id: true, name: true, email: true, stage: true },
      })
    : [];
  const byEmail = new Map(customers.map((c) => [c.email, c]));

  return NextResponse.json({
    items: rows.map((r) => ({
      email: r.email,
      reason: r.reason,
      reasonLabel: REASON_LABEL[r.reason] ?? r.reason,
      source: r.source,
      createdAt: r.createdAt.toISOString(),
      customer: byEmail.get(r.email) ?? null,
    })),
    stats: Object.fromEntries(grouped.map((g) => [g.reason, g._count._all])),
    total: grouped.reduce((n, g) => n + g._count._all, 0),
  });
}

const addSchema = z.object({
  emails: z.array(z.string().email()).min(1).max(200),
  reason: z.enum(["unsubscribe", "hard_bounce", "complaint", "manual"]).default("manual"),
});

export async function POST(req: Request) {
  const parsed = addSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "邮箱格式不对，一行一个" }, { status: 400 });
  }

  let added = 0;
  for (const raw of parsed.data.emails) {
    const email = raw.trim().toLowerCase();
    const exists = await prisma.suppression.findUnique({ where: { email } });
    if (exists) continue;
    await prisma.suppression.create({
      data: { email, reason: parsed.data.reason, source: "manual" },
    });
    added += 1;
  }
  return NextResponse.json({ added });
}

export async function DELETE(req: Request) {
  const email = new URL(req.url).searchParams.get("email")?.trim().toLowerCase();
  if (!email) return NextResponse.json({ error: "缺少 email" }, { status: 400 });

  const deleted = await prisma.suppression.deleteMany({ where: { email } });
  if (deleted.count === 0) return NextResponse.json({ deleted: 0 });

  // 移除黑名单后，把"因退订关闭"的客户放回 AI 托管，否则仍然发不了信
  const customer = await prisma.customer.findUnique({ where: { email } });
  let restored = false;
  if (customer && customer.stage === 6) {
    await prisma.$transaction(async (tx) => {
      await tx.thread.updateMany({
        where: { customerId: customer.id, closedAt: { not: null } },
        data: { closedAt: null, stage: 2, waitingOn: "customer", handler: "ai" },
      });
      await tx.customer.update({
        where: { id: customer.id },
        data: { stage: 2, closeReason: null, lastActivityAt: new Date() },
      });
      await tx.stageHistory.create({
        data: {
          customerId: customer.id,
          fromStage: 6,
          toStage: 2,
          reason: "unsubscribe:removed",
          actor: "user",
        },
      });
    });
    restored = true;
  }

  return NextResponse.json({ deleted: deleted.count, restored });
}
