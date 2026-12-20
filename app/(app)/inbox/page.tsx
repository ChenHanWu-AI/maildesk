import Link from "next/link";
import { prisma } from "@/lib/db";
import InboxActions from "@/components/InboxActions";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);

  const [mails, total] = await Promise.all([
    prisma.inboxMail.findMany({
      where: { status: "new" },
      orderBy: { receivedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.inboxMail.count({ where: { status: "new" } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <h1>收信箱</h1>
      <p className="sub">
        不是客户的人发来的邮件（广告、朋友介绍、官网询盘）。这里不会自动建客户，你决定「转为客户」还是「忽略」。
      </p>

      <div className="panel" style={{ padding: 0 }}>
        {mails.length === 0 ? (
          <div className="muted" style={{ padding: 24, textAlign: "center", fontSize: 13 }}>
            没有新的陌生来信
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th style={{ width: 210 }}>发件人</th>
                <th>内容</th>
                <th style={{ width: 110 }}>时间</th>
                <th style={{ width: 150 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {mails.map((m) => (
                <tr key={m.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{m.fromName || m.fromAddr.split("@")[0]}</div>
                    <div className="mono muted" style={{ fontSize: 11 }}>{m.fromAddr}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>{m.subject || "(无主题)"}</div>
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 2, lineHeight: 1.5 }}>
                      {(m.bodyText ?? "").replace(/\s+/g, " ").slice(0, 120)}
                    </div>
                  </td>
                  <td className="muted" style={{ fontSize: 11.5 }}>
                    {new Date(m.receivedAt).toLocaleString("zh-CN", {
                      month: "2-digit",
                      day: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </td>
                  <td>
                    <InboxActions id={m.id} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="row" style={{ justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
        <span className="muted" style={{ fontSize: 12 }}>
          共 {total} 封待处理，第 {page} / {totalPages} 页
        </span>
        <div className="row" style={{ gap: 8 }}>
          {page > 1 ? (
            <Link className="btn ghost" href={`/inbox?page=${page - 1}`}>上一页</Link>
          ) : (
            <span className="muted" style={{ fontSize: 12 }}>上一页</span>
          )}
          {page < totalPages ? (
            <Link className="btn ghost" href={`/inbox?page=${page + 1}`}>下一页</Link>
          ) : (
            <span className="muted" style={{ fontSize: 12 }}>下一页</span>
          )}
        </div>
      </div>
    </>
  );
}
