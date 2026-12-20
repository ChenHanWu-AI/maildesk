"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** 只有 4 个可手动设置的状态；3（AI 正在处理）是内部状态，界面上归入「AI 托管」 */
// 只保留日常真正会用的四个；成交在微信里发生，不在这套系统里记
const OPTIONS = [
  { v: 1, label: "未发送" },
  { v: 2, label: "AI 托管" },
  { v: 4, label: "待人工" },
  { v: 6, label: "关闭" },
];

export default function StageSelect({
  customerId,
  stage,
  hasOpenThreads,
  hasReply,
  aiEnabled,
}: {
  customerId: number;
  stage: number;
  hasOpenThreads: boolean;
  /** 收到过客户来信没有：没收到就是「已发送·待回」，收到才是「AI 托管」 */
  hasReply: boolean;
  /** AI 开关；false 时即使 stage=2，也要允许再点一次「AI 托管」把它打开 */
  aiEnabled?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // 3 是 AI 正在处理，对外显示成「AI 托管」；5（历史成交）统一显示成「关闭」
  const displayStage = stage === 3 ? 2 : stage === 5 ? 6 : stage;

  async function change(to: number) {
    // 已经是「AI 托管」但 AI 被关掉时，允许再点一次把它重新打开
    if (to === displayStage && !(to === 2 && aiEnabled === false)) return;
    setBusy(true);
    setErr(null);
    setNote(null);
    try {
      const res = await fetch(`/api/customers/${customerId}/stage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ to, expectedStage: stage }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "改状态失败");
      // 交给 AI 时，说明 AI 到底答没答上来，别静默
      if (json.ai) {
        setNote(
          json.ai.hit === true
            ? "AI 已回复客户"
            : json.ai.hit === false
              ? `AI 没把握：${json.ai.reason ?? "已留在待人工"}`
              : (json.ai.reason ?? "已设为 AI 托管"),
        );
      }
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <select
        value={displayStage}
        disabled={busy}
        onChange={(e) => void change(Number(e.target.value))}
        style={{
          width: "100%",
          fontSize: 12,
          padding: "4px 6px",
          borderRadius: 6,
          border: "1px solid #e5e7eb",
          background: "#fff",
          color: "#374151",
        }}
      >
        {OPTIONS.map((o) => (
          <option
            key={o.v}
            value={o.v}
            // 只有「未发送」不能在有未结会话时手改；托管/待人工随时可切
            disabled={hasOpenThreads && o.v === 1 && o.v !== displayStage}
          >
            {o.v === 2 ? (hasReply ? "AI 托管" : "已发送·待回") : o.label}
          </option>
        ))}
      </select>
      {note ? (
        <div style={{ fontSize: 10.5, color: "#166534", marginTop: 4, lineHeight: 1.4 }}>{note}</div>
      ) : null}
      {err ? (
        <div style={{ fontSize: 10.5, color: "#b91c1c", marginTop: 4, lineHeight: 1.4 }}>{err}</div>
      ) : null}
      {busy ? (
        <div style={{ fontSize: 10.5, color: "#6b7280", marginTop: 4 }}>处理中…</div>
      ) : null}
    </div>
  );
}
