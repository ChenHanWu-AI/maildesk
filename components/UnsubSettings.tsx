"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Config {
  enabled: boolean;
  hint: string;
  keywords: string[];
}

export default function UnsubSettings({ initial }: { initial: Config }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial.enabled);
  const [hint, setHint] = useState(initial.hint);
  const [keywords, setKeywords] = useState(initial.keywords.join(", "));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/settings/unsubscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          enabled,
          hint,
          keywords: keywords.split(/[,，]/).map((k) => k.trim()).filter(Boolean),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      setMsg("已保存，下一封群发生效");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, marginBottom: 10 }}>
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        收到退订回复时自动处理（拉黑 + 关闭客户）
      </label>

      <div className="field">
        <label>每封群发末尾追加的提示（留空则不加）</label>
        <textarea
          className="conv-input"
          rows={2}
          value={hint}
          onChange={(e) => setHint(e.target.value)}
          placeholder="如需退订请回复：我要退订（To unsubscribe, reply &quot;unsubscribe&quot;）"
        />
      </div>

      <div className="field">
        <label>额外识别关键词（逗号分隔；内置的「退订 / unsubscribe」始终有效）</label>
        <input
          className="conv-input"
          value={keywords}
          onChange={(e) => setKeywords(e.target.value)}
          placeholder="比如：不要发了, stop, remove me"
        />
      </div>

      <div className="row" style={{ gap: 8, alignItems: "center" }}>
        <button className="btn" onClick={() => void save()} disabled={busy}>
          {busy ? "保存中…" : "保存"}
        </button>
        {msg ? <span className="muted" style={{ fontSize: 12 }}>{msg}</span> : null}
      </div>

      <p className="muted" style={{ fontSize: 11.5, marginTop: 8, lineHeight: 1.6 }}>
        关闭自动处理后，客户回「我要退订」只会被当成普通来信，AI 可能继续回复。
        如果只是不想显示提示语，把上面的输入框清空即可，识别仍然生效。
      </p>
    </div>
  );
}
