"use client";

import { useState } from "react";

export default function KbEditor({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [question, setQuestion] = useState("");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<null | {
    hit: boolean;
    answer: string | null;
    quote: string | null;
    reason: string | null;
    error?: string;
  }>(null);

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/kb", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      setMsg(`已保存（${json.length} 字）`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    if (!question.trim()) return;
    setTesting(true);
    setResult(null);
    try {
      const res = await fetch("/api/kb/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "测试失败");
      setResult(json);
    } catch (e) {
      setResult({
        hit: false,
        answer: null,
        quote: null,
        reason: null,
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <>
      <div className="panel">
        <h2>知识文档</h2>
        <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
          AI 只能依据这里写的内容回答；这里没有的，一律转人工——即使模型自己知道答案。
        </p>
        <textarea
          className="body-input"
          style={{ minHeight: 260, fontFamily: "inherit", fontSize: 13 }}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn" onClick={() => void save()} disabled={saving}>
            {saving ? "保存中…" : "保存"}
          </button>
          <span className="muted" style={{ fontSize: 12 }}>
            {text.length} 字
          </span>
          {msg ? <span className="ok">{msg}</span> : null}
        </div>
      </div>

      <div className="panel">
        <h2>试一句</h2>
        <div className="row" style={{ gap: 8 }}>
          <input
            className="conv-input"
            style={{ maxWidth: 460 }}
            placeholder="例如：What is the minimum order quantity?"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void test();
            }}
          />
          <button className="btn" onClick={() => void test()} disabled={testing}>
            {testing ? "判定中…" : "判定"}
          </button>
        </div>

        {result ? (
          <div style={{ marginTop: 14 }}>
            <div className={`badge ${result.hit ? "s5" : "s4"}`}>
              {result.hit ? "命中 · AI 会直接回" : "未命中 · 转人工"}
            </div>
            {result.error ? <p className="err">{result.error}</p> : null}
            {result.answer ? (
              <div className="preview" style={{ marginTop: 10 }}>
                <div className="preview-head">AI 将回复</div>
                <pre className="preview-body">{result.answer}</pre>
              </div>
            ) : null}
            {result.quote ? (
              <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                依据原文：{result.quote}
              </p>
            ) : null}
            {result.reason ? (
              <p className="muted" style={{ fontSize: 12 }}>
                判定理由：{result.reason}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
