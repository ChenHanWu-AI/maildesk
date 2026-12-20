"use client";

export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  const dbDown = /connect|ECONNREFUSED|database|prisma/i.test(error.message);

  return (
    <div style={{ padding: 32, maxWidth: 560 }}>
      <h1 style={{ fontSize: 18, marginBottom: 8 }}>页面出错了</h1>
      <p className="muted" style={{ fontSize: 13, lineHeight: 1.7 }}>
        {dbDown
          ? "连不上数据库。先确认 PostgreSQL 已启动（docker compose ps），再点重试。"
          : "刚才这次请求失败了。点重试，如果还不行，看终端里 worker/app 的报错。"}
      </p>
      <pre
        style={{
          marginTop: 12,
          padding: 10,
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
          borderRadius: 6,
          fontSize: 11,
          color: "#64748b",
          overflowX: "auto",
        }}
      >
        {error.message}
      </pre>
      <button className="btn" style={{ marginTop: 14 }} onClick={reset}>
        重试
      </button>
    </div>
  );
}
