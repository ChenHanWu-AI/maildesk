"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

export interface SuppressionRow {
  email: string;
  reason: string;
  reasonLabel: string;
  source: string | null;
  createdAt: string;
  customer: { id: number; name: string | null; email: string; stage: number } | null;
}

const REASONS = [
  { value: "", label: "全部原因" },
  { value: "unsubscribe", label: "客户退订" },
  { value: "hard_bounce", label: "硬退信" },
  { value: "complaint", label: "投诉" },
  { value: "manual", label: "手动加入" },
];

function fmt(iso: string) {
  return new Date(iso).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function SuppressionManager({
  initial,
  stats,
}: {
  initial: SuppressionRow[];
  stats: Record<string, number>;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addText, setAddText] = useState("");
  const [addReason, setAddReason] = useState("manual");

  const rows = useMemo(() => {
    const key = q.trim().toLowerCase();
    return initial.filter(
      (r) =>
        (!key || r.email.toLowerCase().includes(key) || (r.customer?.name ?? "").toLowerCase().includes(key)) &&
        (!reason || r.reason === reason),
    );
  }, [initial, q, reason]);

  async function remove(row: SuppressionRow) {
    const extra =
      row.reason === "hard_bounce"
        ? "\n\n这是硬退信：对方地址很可能无效，移除后可能再次退信。"
        : row.customer?.stage === 6
          ? "\n\n移除后，该客户会从「关闭」回到「AI 托管」。"
          : "";
    if (!confirm(`确定移除 ${row.email}？${extra}`)) return;
    setBusy(row.email);
    setMsg(null);
    try {
      const res = await fetch(`/api/suppressions?email=${encodeURIComponent(row.email)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "移除失败");
      setMsg(json.restored ? "已移除，客户已恢复为 AI 托管" : "已移除");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function add() {
    const emails = addText
      .split(/[\s,，;；]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (emails.length === 0) return setMsg("先填邮箱");
    setBusy("add");
    setMsg(null);
    try {
      const res = await fetch("/api/suppressions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ emails, reason: addReason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "添加失败");
      setMsg(`已加入 ${json.added} 个（重复的跳过）`);
      setAddText("");
      setAdding(false);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  function exportCsv() {
    const head = ["email", "reason", "source", "createdAt", "customerName", "customerStage"];
    const lines = rows.map((r) =>
      [
        r.email,
        r.reasonLabel,
        r.source ?? "",
        r.createdAt,
        r.customer?.name ?? "",
        r.customer?.stage ?? "",
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    );
    const blob = new Blob(["\uFEFF" + [head.join(","), ...lines].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `suppressions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <>
      <div className="row" style={{ gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <span className="badge s1">全部 {initial.length}</span>
        <span className="badge s6">退订 {stats.unsubscribe ?? 0}</span>
        <span className="badge s2">硬退 {stats.hard_bounce ?? 0}</span>
        <span className="badge s1">手动 {stats.manual ?? 0}</span>
        <span style={{ flex: 1 }} />
        <input
          className="conv-input"
          style={{ width: 220 }}
          placeholder="搜邮箱或客户名"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select className="conv-input" style={{ width: 130 }} value={reason} onChange={(e) => setReason(e.target.value)}>
          {REASONS.map((r) => (
            <option key={r.value} value={r.value}>{r.label}</option>
          ))}
        </select>
        <button className="btn ghost" onClick={exportCsv} disabled={rows.length === 0}>
          导出 CSV
        </button>
        <button className="btn" onClick={() => setAdding((v) => !v)}>
          {adding ? "取消" : "手动加入"}
        </button>
      </div>

      {adding ? (
        <div className="panel" style={{ marginBottom: 12 }}>
          <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
            一行一个邮箱，或用逗号/空格分隔。加入后这些地址不会再收到任何群发。
          </p>
          <textarea
            className="conv-input"
            rows={4}
            value={addText}
            onChange={(e) => setAddText(e.target.value)}
            placeholder="a@example.com&#10;b@example.com"
          />
          <div className="row" style={{ marginTop: 8, gap: 8 }}>
            <select
              className="conv-input"
              style={{ width: 140 }}
              value={addReason}
              onChange={(e) => setAddReason(e.target.value)}
            >
              <option value="manual">手动加入</option>
              <option value="unsubscribe">客户退订</option>
              <option value="hard_bounce">硬退信</option>
              <option value="complaint">投诉</option>
            </select>
            <button className="btn" onClick={() => void add()} disabled={busy !== null}>
              {busy === "add" ? "加入中…" : "加入名单"}
            </button>
          </div>
        </div>
      ) : null}

      {msg ? <p className="muted" style={{ fontSize: 12 }}>{msg}</p> : null}

      <table>
        <thead>
          <tr>
            <th>邮箱</th>
            <th>原因</th>
            <th>来源</th>
            <th>时间</th>
            <th>客户</th>
            <th style={{ width: 80 }} />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.email}>
              <td className="mono">{r.email}</td>
              <td>
                <span className={`badge ${r.reason === "unsubscribe" ? "s6" : r.reason === "hard_bounce" ? "s2" : "s1"}`}>
                  {r.reasonLabel}
                </span>
              </td>
              <td className="muted">{r.source === "reply" ? "回信退订" : r.source === "imap_dsn" ? "退信" : "手动"}</td>
              <td className="muted">{fmt(r.createdAt)}</td>
              <td>
                {r.customer ? (
                  <a className="link" href={`/?c=${r.customer.id}`}>
                    {r.customer.name ?? r.customer.email}
                  </a>
                ) : (
                  <span className="muted">不在通讯录</span>
                )}
              </td>
              <td>
                <button
                  className="link"
                  style={{ background: "none", border: "none", cursor: "pointer" }}
                  disabled={busy === r.email}
                  onClick={() => void remove(r)}
                >
                  移除
                </button>
              </td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="muted" style={{ padding: 24, textAlign: "center" }}>
                没有匹配的退订/黑名单记录
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      <p className="muted" style={{ fontSize: 11.5, marginTop: 10, lineHeight: 1.6 }}>
        移除只影响"以后是否还发"：客户如果因退订被关闭，会同时恢复为「AI 托管」。
        硬退信说明地址很可能无效，移除前想清楚。
      </p>
    </>
  );
}
