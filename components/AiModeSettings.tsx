"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function AiModeSettings({ initial }: { initial: "auto" | "draft" }) {
  const router = useRouter();
  const [mode, setMode] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save(next: "auto" | "draft") {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/settings/ai-mode", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: next }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      setMode(next);
      setMsg(next === "draft" ? "已设为只出草稿，下一封生效" : "已设为自动回复，下一封生效");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="row" style={{ gap: 16, alignItems: "center" }}>
        <label style={{ fontSize: 13 }}>
          <input type="radio" checked={mode === "auto"} disabled={busy} onChange={() => void save("auto")} /> 直接发送：AI 命中知识库就自动回
        </label>
        <label style={{ fontSize: 13 }}>
          <input type="radio" checked={mode === "draft"} disabled={busy} onChange={() => void save("draft")} /> 只出草稿：AI 写好，你点发送
        </label>
      </div>
      <p className="muted" style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.6 }}>
        草稿模式：AI 判定命中后不直接发，只在会话里生成草稿；你确认后再点「发送」。
        适合刚上线的观察期。
      </p>
      {msg ? <p className="muted" style={{ fontSize: 12 }}>{msg}</p> : null}
    </div>
  );
}
