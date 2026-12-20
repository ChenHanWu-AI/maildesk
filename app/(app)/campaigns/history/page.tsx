import Link from "next/link";
import { prisma } from "@/lib/db";
import CampaignActions from "@/components/CampaignActions";
import AutoRefresh from "@/components/AutoRefresh";
import UnknownRecipients from "@/components/UnknownRecipients";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  cancelled: "已取消",
  draft: "草稿",
  sending: "发送中",
  paused: "已暂停",
  done: "已完成",
};

const STATUS_CLASS: Record<string, string> = {
  draft: "s1",
  sending: "s3",
  paused: "s2",
  cancelled: "s6",
  done: "s5",
};

export default async function CampaignHistoryPage() {
  const campaigns = await prisma.campaign.findMany({
    orderBy: { id: "desc" },
    take: 50,
  });

  const bounceWhere = {status:"bounced"};
  const [bounceCount, returned] = await Promise.all([
    prisma.campaignRecipient.count({where:bounceWhere}),
    prisma.campaignRecipient.findMany({where:bounceWhere, orderBy:{sentAt:"desc"},take:100,
      select:{campaignId:true,customerId:true,error:true,customer:{select:{email:true}}}})
  ]);
  const unknown = await prisma.campaignRecipient.findMany({
    where: { status: "unknown" },
    include: {
      customer: { select: { email: true } },
      campaign: { select: { name: true } },
    },
    orderBy: { lockedAt: "desc" },
    take: 50,
  });

  const grouped = await prisma.campaignRecipient.groupBy({
    by: ["campaignId", "status"],
    where: { campaignId: { in: campaigns.map((c) => c.id) } },
    _count: { _all: true },
  });

  const counts = new Map<number, Record<string, number>>();
  for (const g of grouped) {
    const row = counts.get(g.campaignId) ?? {};
    row[g.status] = g._count._all;
    counts.set(g.campaignId, row);
  }

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1>批次记录</h1>
      <AutoRefresh seconds={10} />
          <p className="sub" style={{ marginBottom: 14 }}>
            最近 50 个群发批次。发送中可以暂停，暂停后能继续。
          </p>
        </div>
        <Link className="btn ghost" href="/campaigns">
          新建群发
        </Link>
      </div>

      {bounceCount > 0 && <details open style={{marginBottom:20}}>
        <summary style={{cursor:"pointer"}}>群发退信 · 共 {bounceCount} 封{bounceCount>100?"（显示最近发出的 100 封）":""}</summary>
        <table><thead><tr><th>批次</th><th>收件地址</th><th>退信原因与处理</th></tr></thead>
          <tbody>{returned.map(r=><tr key={r.campaignId+"-"+r.customerId}>
            <td>#{r.campaignId}</td><td>{r.customer.email}</td><td>{r.error}</td>
          </tr>)}</tbody>
        </table>
      </details>}
      <UnknownRecipients
        rows={unknown.map((u) => ({
          campaignId: u.campaignId,
          customerId: u.customerId,
          email: u.customer.email,
          campaignName: u.campaign.name,
          at: u.smtpStartedAt?.toISOString() ?? null,
        }))}
      />

      <table>
        <thead>
          <tr>
            <th>批次</th>
            <th>状态</th>
            <th>进度</th>
            <th>时间</th>
            <th style={{ width: 80 }} />
          </tr>
        </thead>
        <tbody>
          {campaigns.map((c) => {
            const n = counts.get(c.id) ?? {};
            const sent = n.sent ?? 0;
            const failed = n.failed ?? 0;
            const skipped = n.skipped ?? 0;
            const pending = (n.pending ?? 0) + (n.sending ?? 0);
            const unknownCount = n.unknown ?? 0;
            return (
              <tr key={c.id}>
                <td>
                  <div style={{ fontWeight: 600 }}>{c.name}</div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    {c.subject}
                  </div>
                </td>
                <td>
                  <span className={`badge ${STATUS_CLASS[c.status] ?? "s1"}`}>
                    {STATUS_LABEL[c.status] ?? c.status}
                  </span>
                </td>
                <td className="muted">
                  已提交 {sent + (n.bounced ?? 0)} / 共 {c.total}{c.replied ? ` · 回复 ${c.replied}` : ""}{c.bounced ? ` · 退信 ${c.bounced}` : ""}
                  {failed ? ` · 失败 ${failed}` : ""}
                  {skipped ? ` · 跳过 ${skipped}` : ""}
                  {pending ? ` · 待发 ${pending}` : ""}
                  {unknownCount ? ` · 待确认 ${unknownCount}` : ""}
                </td>
                <td className="muted">
                  {new Date(c.createdAt).toLocaleString("zh-CN", {
                    month: "2-digit",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </td>
                <td>
                  <CampaignActions id={c.id} status={c.status} />
                </td>
              </tr>
            );
          })}
          {campaigns.length === 0 ? (
            <tr>
              <td colSpan={5} className="muted" style={{ padding: 24, textAlign: "center" }}>
                还没有批次
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </>
  );
}
