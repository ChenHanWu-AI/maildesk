"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function InboxActions({ id }: { id: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function act(path: string) {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(path, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "操作失败");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="row" style={{ gap: 8 }}>
      <button
        className="btn ghost"
        disabled={busy}
        onClick={() => void act(`/api/inbox/${id}/convert`)}
        style={{ fontSize: 12, padding: "5px 10px" }}
      >
        转为客户
      </button>
      <button
        className="link"
        disabled={busy}
        onClick={() => void act(`/api/inbox/${id}/ignore`)}
        style={{ background: "none", border: "none", cursor: "pointer", fontSize: 12 }}
      >
        忽略
      </button>
      {err ? <span className="err" style={{ fontSize: 11 }}>{err}</span> : null}
    </div>
  );
}
