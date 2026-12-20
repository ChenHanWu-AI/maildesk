"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface UnknownRow {
  campaignId: number;
  customerId: number;
  email: string;
  campaignName: string;
  at: string | null;
}

export default function UnknownRecipients({ rows }: { rows: UnknownRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function resolve(row: UnknownRow, action: "sent" | "pending") {
    const key = `${row.campaignId}-${row.customerId}`;
    setBusy(key);
    setMsg(null);
    try {
      const res = await fetch("/api/campaigns/unknown", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ campaignId: row.campaignId, customerId: row.customerId, action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "处理失败");
      setMsg(action === "sent" ? "已标记为已发送" : "已放回队列，会重新发");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  if (rows.length === 0) return null;

  return (
    <div className="panel" style={{ borderColor: "#fca5a5", background: "#fef2f2" }}>
      <h2 style={{ color: "#991b1b", marginTop: 0 }}>
        待确认发送（{rows.length}）
      </h2>
      <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
        这些邮件已经交给 SMTP，但结果不明（超时/断线/进程被杀）。系统不会自动重发。
        请去邮箱「已发送」核对收件人和时间，再点「已发」或「没发」。
      </p>
      <table>
        <tbody>
          {rows.map((r) => {
            const key = `${r.campaignId}-${r.customerId}`;
            return (
              <tr key={key}>
                <td>
                  <div style={{ fontWeight: 600 }}>{r.email}</div>
                  <div className="muted" style={{ fontSize: 11.5 }}>{r.campaignName}</div>
                </td>
                <td className="muted" style={{ fontSize: 12 }}>
                  {r.at ? new Date(r.at).toLocaleString("zh-CN") : "时间未知"}
                </td>
                <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                  <button
                    className="btn ghost"
                    style={{ fontSize: 12, marginRight: 6 }}
                    disabled={busy === key}
                    onClick={() => void resolve(r, "pending")}
                  >
                    没发
                  </button>
                  <button
                    className="btn"
                    style={{ fontSize: 12 }}
                    disabled={busy === key}
                    onClick={() => void resolve(r, "sent")}
                  >
                    已发
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {msg ? <p className="muted" style={{ fontSize: 12 }}>{msg}</p> : null}
    </div>
  );
}
