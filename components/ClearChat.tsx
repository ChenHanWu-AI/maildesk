"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function ClearChat({ customerId }: { customerId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function clear() {
    if (
      !confirm(
        "清空聊天记录？\n\n消息会全部删除，并且这条会话会回到「AI 托管」——之后客户再来信，AI 会直接回复。",
      )
    ) {
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/messages/clear", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customerId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "清空失败");
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ textAlign: "right" }}>
      <button
        onClick={() => void clear()}
        disabled={busy}
        className="link"
        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, fontSize: 12 }}
      >
        清空记录
      </button>
      {err ? <div className="err" style={{ fontSize: 10 }}>{err}</div> : null}
    </div>
  );
}
