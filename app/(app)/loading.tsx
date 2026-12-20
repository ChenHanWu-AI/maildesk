export default function Loading() {
  return (
    <div style={{ padding: 24 }}>
      <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>加载中…</div>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          style={{
            height: 44,
            marginBottom: 10,
            borderRadius: 8,
            background: "#f1f5f9",
          }}
        />
      ))}
    </div>
  );
}
