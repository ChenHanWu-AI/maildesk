"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function CampaignActions({
  id,
  status,
}: {
  id: number;
  status: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function call(path: string) {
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
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
      {status === "sending" ? (
        <button
          className="link"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}
          onClick={() => void call(`/api/campaigns/${id}/pause`)}
          disabled={busy}
        >
          暂停
        </button>
      ) : null}
      {status === "paused" ? (
        <button
          className="link"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}
          onClick={() => void call(`/api/campaigns/${id}/start`)}
          disabled={busy}
        >
          继续
        </button>
      ) : null}
      {status !== "done" && status !== "cancelled" ? (
        <button
          className="link"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 0, color: "#b91c1c" }}
          onClick={() => {
            if (!confirm("取消这个批次？还没发出去的会全部作废，已发的不受影响。")) return;
            void call(`/api/campaigns/${id}/cancel`);
          }}
          disabled={busy}
        >
          取消
        </button>
      ) : null}
      {err ? <span className="err" style={{ fontSize: 11 }}>{err}</span> : null}
    </span>
  );
}
