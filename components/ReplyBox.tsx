"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Att {
  id: number;
  filename: string;
  size: number;
}

export default function ReplyBox({ customerId }: { customerId: number }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [atts, setAtts] = useState<Att[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      for (const f of Array.from(files)) fd.append("file", f);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "上传失败");
      setAtts((prev) => [...prev, ...json.attachments].slice(0, 5));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  }

  async function send() {
    if (!text.trim() && atts.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/messages/reply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customerId,
          text,
          attachmentIds: atts.map((a) => a.id),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "发送失败");
      setText("");
      setAtts([]);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="chat-foot-wrap">
      {error ? <div className="err" style={{ padding: "0 14px 6px" }}>{error}</div> : null}

      {atts.length ? (
        <div style={{ padding: "6px 14px 0", display: "flex", gap: 6, flexWrap: "wrap" }}>
          {atts.map((a) => (
            <span key={a.id} className="att-chip">
              📎 {a.filename}
              <span className="att-size">{Math.round(a.size / 1024)} KB</span>
              <button
                type="button"
                className="att-remove"
                onClick={() => setAtts((prev) => prev.filter((x) => x.id !== a.id))}
                aria-label="移除"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="chat-foot">
        <label className="att-add" title="添加附件">
          📎
          <input
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={(e) => void upload(e.target.files)}
          />
        </label>
        <textarea
          placeholder="写回复…（Ctrl+Enter 发送）"
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") void send();
          }}
        />
        <button className="btn" onClick={() => void send()} disabled={busy || uploading || (!text.trim() && atts.length === 0)}>
          {busy ? "发送中…" : uploading ? "上传中…" : !text.trim() && atts.length > 0 ? "发送附件" : "发送"}
        </button>
      </div>
    </div>
  );
}
