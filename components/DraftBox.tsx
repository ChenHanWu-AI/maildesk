"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface Draft {
  id: number;
  subject: string | null;
  bodyText: string | null;
}

export default function DraftBox({ drafts }: { drafts: Draft[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [form, setForm] = useState({ subject: "", bodyText: "" });
  const [msg, setMsg] = useState<string | null>(null);

  if (drafts.length === 0) return null;

  async function act(id: number, kind: "send" | "discard") {
    setBusy(id);
    setMsg(null);
    try {
      const res = await fetch(`/api/messages/drafts/${id}/${kind}`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "操作失败");
      setMsg(kind === "send" ? "已发送" : "已丢弃");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function save(id: number) {
    setBusy(id);
    setMsg(null);
    try {
      const res = await fetch(`/api/messages/drafts/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      setMsg("草稿已保存");
      setEditing(null);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="panel" style={{ borderColor: "#fcd34d", background: "#fffbeb", marginBottom: 8 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "#92400e", marginBottom: 6 }}>
        AI 草稿待发送（{drafts.length}）
      </div>
      {drafts.map((d) => (
        <div key={d.id} style={{ borderTop: "1px solid #fde68a", paddingTop: 6, marginTop: 6 }}>
          {editing === d.id ? (
            <>
              <input
                className="conv-input"
                style={{ fontSize: 12, marginBottom: 4 }}
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
              />
              <textarea
                className="conv-input"
                rows={6}
                style={{ fontSize: 12 }}
                value={form.bodyText}
                onChange={(e) => setForm({ ...form, bodyText: e.target.value })}
              />
              <div className="row" style={{ gap: 8, marginTop: 6 }}>
                <button className="btn" style={{ fontSize: 12 }} disabled={busy === d.id} onClick={() => void save(d.id)}>
                  保存
                </button>
                <button className="btn ghost" style={{ fontSize: 12 }} onClick={() => setEditing(null)}>
                  取消
                </button>
              </div>
            </>
          ) : (
            <>
              <div style={{ fontSize: 12, fontWeight: 600 }}>{d.subject}</div>
              <div className="muted" style={{ fontSize: 12, whiteSpace: "pre-wrap", maxHeight: 120, overflow: "auto" }}>
                {d.bodyText}
              </div>
              <div className="row" style={{ gap: 8, marginTop: 6 }}>
                <button className="btn" style={{ fontSize: 12 }} disabled={busy === d.id} onClick={() => void act(d.id, "send")}>
                  发送
                </button>
                <button
                  className="btn ghost"
                  style={{ fontSize: 12 }}
                  onClick={() => {
                    setEditing(d.id);
                    setForm({ subject: d.subject ?? "", bodyText: d.bodyText ?? "" });
                  }}
                >
                  编辑
                </button>
                <button className="btn ghost" style={{ fontSize: 12 }} disabled={busy === d.id} onClick={() => void act(d.id, "discard")}>
                  丢弃
                </button>
              </div>
            </>
          )}
        </div>
      ))}
      {msg ? <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>{msg}</div> : null}
    </div>
  );
}
