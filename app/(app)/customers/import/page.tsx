"use client";

import { useState } from "react";
import Link from "next/link";

interface PreviewResp {
  fileName: string;
  headers: string[];
  mapping: Record<string, number>;
  counts: {
    total: number;
    success: number;
    duplicate: number;
    repeatedInFile: number;
    invalid: number;
    suppressed: number;
  };
  preview: Array<{ row: number; email: string; name: string; address: string; company: string }>;
  valid: Array<{ email: string; name: string; address: string; company: string }>;
  invalidRows: Array<{ row: number; reason: string }>;
  truncated: boolean;
}

export default function ImportPage() {
  const [busy, setBusy] = useState(false);
  const [data, setData] = useState<PreviewResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const [over, setOver] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    setDone(null);
    setData(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/import/preview", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "解析失败");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!data) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: data.valid,
          source: data.fileName,
          counts: {
            total: data.counts.total,
            invalid: data.counts.invalid,
            suppressed: data.counts.suppressed,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "导入失败");
      setDone(json.added);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>导入客户</h1>
      <p className="sub">
        Excel 三列：邮箱 / 客户名称 / 客户地址。表头能自动识别，也可以手工指定列。
      </p>

      <div
        className={`drop ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void upload(f);
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
          把 .xlsx / .csv 拖到这里
        </div>
        <div className="muted" style={{ marginBottom: 14 }}>
          也可以在下面选择文件；导入前会先校验，不会直接写库
        </div>
        <label className="btn" style={{ display: "inline-block" }}>
          选择文件
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
          />
        </label>
      </div>

      {busy ? <p className="muted">处理中…</p> : null}
      {error ? <p className="err">出错了：{error}</p> : null}

      {data ? (
        <>
          <div className="summary">
            <div className="s">
              <div className="n">{data.counts.total}</div>
              <div className="l">文件行数</div>
            </div>
            <div className="s">
              <div className="n" style={{ color: "#15803d" }}>
                {data.counts.success}
              </div>
              <div className="l">可导入</div>
            </div>
            <div className="s">
              <div className="n">{data.counts.duplicate}</div>
              <div className="l">库内重复</div>
            </div>
            <div className="s">
              <div className="n">{data.counts.repeatedInFile}</div>
              <div className="l">文件内重复</div>
            </div>
            <div className="s">
              <div className="n" style={{ color: "#b91c1c" }}>
                {data.counts.invalid}
              </div>
              <div className="l">格式无效</div>
            </div>
            <div className="s">
              <div className="n">{data.counts.suppressed}</div>
              <div className="l">退订/黑名单</div>
            </div>
          </div>

          <div className="panel">
            <h2>列映射</h2>
            <div className="row">
              {Object.entries(data.mapping).map(([k, v]) => (
                <span key={k} className="badge s2">
                  {k} → 第 {Number(v) + 1} 列（{data.headers[Number(v)] ?? "?"}）
                </span>
              ))}
              {Object.keys(data.mapping).length === 0 ? (
                <span className="muted">没识别到表头，请确认第一行是「邮箱 / 客户名称 / 客户地址」</span>
              ) : null}
            </div>
          </div>

          <div className="panel">
            <h2>预览（前 20 行）</h2>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 60 }}>行号</th>
                  <th>邮箱</th>
                  <th>客户名称</th>
                  <th>地址</th>
                </tr>
              </thead>
              <tbody>
                {data.preview.map((r) => (
                  <tr key={r.row}>
                    <td className="muted">{r.row}</td>
                    <td className="mono">{r.email}</td>
                    <td>{r.name}</td>
                    <td className="muted">{r.address}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.invalidRows.length > 0 ? (
              <p className="err" style={{ marginTop: 10 }}>
                有 {data.invalidRows.length} 行有问题，例如第 {data.invalidRows[0]!.row} 行：
                {data.invalidRows[0]!.reason}（其余行会正常导入）
              </p>
            ) : null}
            {data.truncated ? (
              <p className="muted">文件太大，本次只处理前 5000 条可导入记录。</p>
            ) : null}
          </div>

          <div className="row">
            <button className="btn" onClick={() => void commit()} disabled={busy || data.valid.length === 0}>
              确认导入 {data.valid.length} 条
            </button>
            <button className="btn ghost" onClick={() => setData(null)} disabled={busy}>
              取消
            </button>
          </div>
        </>
      ) : null}

      {done !== null ? (
        <div className="panel" style={{ marginTop: 20 }}>
          <p className="ok" style={{ margin: 0 }}>
            已导入 {done} 条客户，全部进入「空白」阶段，可以开始群发。
          </p>
          <div className="row" style={{ marginTop: 12 }}>
            <Link className="btn" href="/customers">
              查看客户
            </Link>
            <Link className="btn ghost" href="/">
              打开会话
            </Link>
          </div>
        </div>
      ) : null}
    </>
  );
}
