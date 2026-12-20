"use client";

import Personal from "./Personal";
import { useRouter } from "next/navigation";
import { useState } from "react";

export interface ContactRow {
  website:string;profile:string;needs:string;grade:string;checkedAt:string;
  id: number;
  name: string;
  nameRaw: string;
  email: string;
  company: string;
  country: string;
  salutation: string;
  title: string;
  note: string;
  tags: string[];
  stage: number;
  source: string;
  lastContact: string;
  deleted: boolean;
}

import { STAGE_LABEL, type CustomerStage } from "@/lib/stage";

function fmt(iso: string) {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 864e5);
  if (days <= 0) return "今天";
  if (days === 1) return "昨天";
  if (days < 30) return `${days} 天前`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export default function ContactsTable({
  rows,
  trash,
}: {
  rows: ContactRow[];
  trash: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [editing, setEditing] = useState<ContactRow | null>(null);
  const [form, setForm] = useState({ name: "", salutation: "", title: "", company: "", country: "", note: "", tags: "" });
  const [saving, setSaving] = useState(false);

  function openEdit(r: ContactRow) {
    setEditing(r);
    setForm({
      name: r.nameRaw,
      salutation: r.salutation ?? "",
      title: r.title ?? "",
      company: r.company,
      country: r.country,
      note: r.note ?? "",
      tags: (r.tags ?? []).join(", "),
    });
  }

  async function saveEdit() {
    if (!editing) return;
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/customers/${editing.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...form,
          tags: form.tags.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      setEditing(null);
      setMsg("已保存");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const allChecked = rows.length > 0 && selected.size === rows.length;

  function toggle(id: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function act(action: "delete" | "restore", ids: number[]) {
    if (ids.length === 0) return;
    if (action === "delete" && !confirm(`确定删除这 ${ids.length} 个客户？会进回收站，可恢复。`)) {
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/customers/bulk", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ids }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "操作失败");
      setMsg(action === "delete" ? `已移入回收站 ${json.affected} 个` : `已恢复 ${json.affected} 个`);
      setSelected(new Set());
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function enqueue() {
    const ids = [...selected];
    if (ids.length === 0) return;
    router.push(`/campaigns?ids=${ids.join(",")}`);
  }

  return (
    <>
      {selected.size > 0 ? (
        <div className="bulk-bar">
          <span>已选 {selected.size} 人</span>
          <div className="row" style={{ gap: 8 }}>
            {!trash ? (
              <>
                <Personal rows={rows.filter(r=>selected.has(r.id))}/>
                <button className="btn ghost" onClick={enqueue} disabled={busy}>
                  加入群发
                </button>
                <button
                  className="btn danger"
                  onClick={() => void act("delete", [...selected])}
                  disabled={busy}
                >
                  删除
                </button>
              </>
            ) : (
              <button
                className="btn"
                onClick={() => void act("restore", [...selected])}
                disabled={busy}
              >
                恢复
              </button>
            )}
          </div>
        </div>
      ) : null}

      {msg ? <p className="ok" style={{ fontSize: 12 }}>{msg}</p> : null}

      <table>
        <thead>
          <tr>
            <th style={{ width: 34 }}>
              <input
                type="checkbox"
                checked={allChecked}
                onChange={(e) =>
                  setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())
                }
              />
            </th>
            <th>客户</th>
            <th>公司</th>
            <th>国家</th>
            <th>状态</th>
            <th>最后联系</th>
            <th style={{ width: 90 }} />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
              </td>
              <td>
                <div style={{ fontWeight: 600 }}>{r.name}</div>
                <div className="mono muted">{r.email}</div>
                {r.title ? <div className="muted" style={{ fontSize: 11 }}>{r.title}</div> : null}
                {r.tags?.length ? (
                  <div style={{ marginTop: 2 }}>
                    {r.tags.map((t) => (
                      <span key={t} className="pill muted-pill" style={{ marginRight: 4 }}>{t}</span>
                    ))}
                  </div>
                ) : null}
              </td>
              <td className="muted">{r.company || "—"} {r.grade && <b>{r.grade}级</b>}{!trash && <div><Personal rows={[r]} compact/></div>}</td>
              <td>{r.country || <span className="muted">—</span>}</td>
              <td>
                {r.stage === 4 ? (
                  <a className="badge s4" href={`/?stage=4&c=${r.id}`} title={`打开 ${r.email} 的会话`} style={{cursor:"pointer",textDecoration:"underline",textUnderlineOffset:3}}>待人工</a>
                ) : <span className={`badge s${r.stage}`}>{STAGE_LABEL[r.stage as CustomerStage]}</span>}
              </td>
              <td className="muted">{fmt(r.lastContact)}</td>
              <td>
                {!trash ? (
                  <>
                    <a className="link" href={`/?c=${r.id}`} style={{ fontSize: 12 }}>
                      会话
                    </a>
                    <button
                      className="link"
                      style={{
                        background: "none",
                        border: "none",
                        cursor: "pointer",
                        fontSize: 12,
                        marginLeft: 10,
                      }}
                      onClick={() => openEdit(r)}
                    >
                      编辑
                    </button>
                  </>
                ) : null}
              </td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="muted" style={{ padding: 24, textAlign: "center" }}>
                {trash ? "回收站是空的" : "没有匹配的客户"}
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      {editing ? (
        <div className="modal-mask" onClick={() => setEditing(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 15, marginBottom: 10 }}>编辑客户 · {editing.email}</h2>
            {(
              [
                ["name", "姓名"],
                ["salutation", "称呼（Mr. / 尊敬的）"],
                ["title", "职位（Purchasing Manager）"],
                ["company", "公司"],
                ["country", "国家"],
                ["tags", "标签（逗号分隔）"],
              ] as Array<[keyof typeof form, string]>
            ).map(([key, label]) => (
              <div className="field" key={key}>
                <label>{label}</label>
                <input
                  className="conv-input"
                  value={form[key]}
                  onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
                />
              </div>
            ))}
            <div className="field">
              <label>备注</label>
              <textarea
                className="conv-input"
                rows={3}
                value={form.note}
                onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
              />
            </div>
            <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
              <button className="btn ghost" onClick={() => setEditing(null)} disabled={saving}>
                取消
              </button>
              <button className="btn" onClick={() => void saveEdit()} disabled={saving}>
                {saving ? "保存中…" : "保存"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
