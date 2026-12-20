"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function AiKeySettings({
  initial,
}: {
  initial: { baseUrl: string; model: string; hasKey: boolean };
}) {
  const router = useRouter();
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [model, setModel] = useState(initial.model);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/settings/mail", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ai: { baseUrl, model, apiKey } }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      setMsg("已保存，下一封生效");
      setApiKey("");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="row" style={{ gap: 8 }}>
        <input
          className="conv-input"
          placeholder="API Base URL（DeepSeek 默认 https://api.deepseek.com/v1）"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
        />
        <input
          className="conv-input"
          style={{ width: 170 }}
          placeholder="模型，如 deepseek-chat"
          value={model}
          onChange={(e) => setModel(e.target.value)}
        />
      </div>
      <input
        className="conv-input"
        style={{ marginTop: 6 }}
        type="password"
        placeholder={initial.hasKey ? "已保存，留空不改" : "DeepSeek API Key"}
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
      />
      <div className="row" style={{ gap: 8, marginTop: 8, alignItems: "center" }}>
        <button className="btn" onClick={() => void save()} disabled={busy}>
          {busy ? "保存中…" : "保存"}
        </button>
        <span className="muted" style={{ fontSize: 12 }}>
          {initial.hasKey ? "当前已配置 Key；留空保存不会覆盖" : "未配置 Key 时 AI 只转人工，不会回复"}
        </span>
      </div>
      {msg ? <p className="muted" style={{ fontSize: 12 }}>{msg}</p> : null}
    </div>
  );
}
