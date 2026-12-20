import { prisma } from "@/lib/db";
import SuppressionManager, { type SuppressionRow } from "@/components/SuppressionManager";

export const dynamic = "force-dynamic";

const REASON_LABEL: Record<string, string> = {
  unsubscribe: "客户退订",
  hard_bounce: "硬退信",
  complaint: "投诉",
  manual: "手动加入",
};

export default async function SuppressionsPage() {
  const [rows, grouped] = await Promise.all([
    prisma.suppression.findMany({ orderBy: { createdAt: "desc" }, take: 500 }),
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

  const items: SuppressionRow[] = rows.map((r) => ({
    email: r.email,
    reason: r.reason,
    reasonLabel: REASON_LABEL[r.reason] ?? r.reason,
    source: r.source,
    createdAt: r.createdAt.toISOString(),
    customer: byEmail.get(r.email) ?? null,
  }));

  const stats = Object.fromEntries(grouped.map((g) => [g.reason, g._count._all]));

  return (
    <>
      <h1>退订名单</h1>
      <p className="sub">
        所有不会再收到群发的地址。退订、硬退、投诉、手动加入都在这里；
        移除只影响以后是否发送，不会删除历史邮件。
      </p>
      <SuppressionManager initial={items} stats={stats} />
    </>
  );
}
