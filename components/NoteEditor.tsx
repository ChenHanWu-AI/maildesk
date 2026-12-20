"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function NoteEditor({
  customerId,
  note,
}: {
  customerId: number;
  note: string | null;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note ?? "");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const res = await fetch(`/api/customers/${customerId}/note`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ note: text }),
      });
      if (!res.ok) throw new Error("保存失败");
      setEditing(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <button
        className="note-line"
        onClick={() => setEditing(true)}
        title="点一下改备注"
        style={{
          background: "none",
          border: "none",
          padding: 0,
          cursor: "pointer",
          textAlign: "left",
          fontSize: 11.5,
          color: note ? "#92400e" : "#94a3b8",
          marginTop: 2,
          display: "block",
        }}
      >
        {note ? `📝 ${note.slice(0, 60)}` : "＋ 加备注"}
      </button>
    );
  }

  return (
    <div style={{ marginTop: 4 }}>
      <textarea
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="价格敏感 / 要样品 / 朋友介绍…"
        style={{
          width: 260,
          minHeight: 52,
          fontSize: 12,
          padding: 6,
          border: "1px solid #e5e7eb",
          borderRadius: 6,
        }}
      />
      <div style={{ marginTop: 4, display: "flex", gap: 8 }}>
        <button className="btn" style={{ fontSize: 11, padding: "3px 8px" }} onClick={() => void save()} disabled={busy}>
          保存
        </button>
        <button
          className="link"
          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 11 }}
          onClick={() => {
            setText(note ?? "");
            setEditing(false);
          }}
        >
          取消
        </button>
      </div>
    </div>
  );
}
