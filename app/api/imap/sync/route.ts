import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 手动同步收信：只写一个标志位，由 worker（唯一 IMAP 消费者）执行，
 * 避免 API 和 worker 并发连同一个邮箱。
 */
export async function POST() {
  const hb = await prisma.setting.findUnique({ where: { key: "worker:heartbeat" } });
  const beatAt = (hb?.value as { at?: string } | undefined)?.at;
  const age = beatAt ? Date.now() - new Date(beatAt).getTime() : Infinity;
  if (!beatAt || age > 90_000) {
    return NextResponse.json(
      { error: "worker 未运行，暂时无法同步（先把 worker 起起来）" },
      { status: 503 },
    );
  }

  const now = new Date().toISOString();
  await prisma.setting.upsert({
    where: { key: "imap:syncRequestedAt" },
    update: { value: { at: now } },
    create: { key: "imap:syncRequestedAt", value: { at: now } },
  });

  // 最多等 15 秒：worker 每 2 秒看一次标志位
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const done = await prisma.setting.findUnique({ where: { key: "imap:syncFinishedAt" } });
    const finishedAt = (done?.value as { at?: string } | undefined)?.at;
    if (finishedAt && finishedAt >= now) {
      return NextResponse.json({ ok: true, finishedAt });
    }
  }

  return NextResponse.json(
    { queued: true, message: "已请求同步，稍后刷新" },
    { status: 202 },
  );
}
