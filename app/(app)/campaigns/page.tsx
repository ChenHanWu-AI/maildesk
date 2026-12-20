"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { htmlToText, cidToPreview, sanitizeEmailHtml } from "@/lib/markdown";
import offers from "@/lib/manual-offers.json";
import { escapeHtml } from "@/lib/template";

interface Candidate {
  id: number;
  name: string;
  email: string;
  country: string | null;
  company: string | null;
  salutation?: string | null;
  title?: string | null;
  stage: number;
  lastSentAt?: string | null;
  daysSinceSent?: number | null;
  everReplied?: boolean;
}

const STAGE_OPTIONS = [
  { v: 1, label: "未发送（第一次开发）" },
  { v: 2, label: "已发送·待回（再发一批）" },
];

type TemplateId = keyof typeof offers;
const featured = [
  ["quote","询价确认","#102941","#a3e8dd"],
  ["sample","样品评估","#f8eee4","#914829"],
  ["followup","进度跟进","#064f48","#b6f0d1"],
  ["meeting","会议邀约","#322751","#dfccff"],
] as const;
const DEFAULT_BODY = offers.en.html;

function renderHtml(html: string, vars: Record<string, string>) {
  return html.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (raw, k: string) =>
    k in vars ? escapeHtml(vars[k]!).replace(/\n/g, "<br>") : raw,
  );
}

function render(text: string, vars: Record<string, string>) {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (raw, k: string) =>
    k in vars ? vars[k]! : raw,
  );
}

export default function CampaignsPage() {
  const [stage, setStage] = useState(1);
  const [minDays, setMinDays] = useState(0);
  const [q, setQ] = useState("");
  const [country, setCountry] = useState("");
  const [countries, setCountries] = useState<string[]>([]);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const [bodyHtml, setBodyHtml] = useState("");
  const [signature, setSignature] = useState("");
  const [canSend, setCanSend] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);

  const [name, setName] = useState(offers.en.name);
  const [subject, setSubject] = useState(offers.en.subject);
  const [body, setBody] = useState(htmlToText(DEFAULT_BODY));
  const [templateId, setTemplateId] = useState<TemplateId>("en");
  const [ready, setReady] = useState(false);
  const original = useRef("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<Array<{ id: number; filename: string; size: number }>>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ status: string; counts: Record<string, number>; total: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const usp = new URLSearchParams({ stage: String(stage) });
      if (q.trim()) usp.set("q", q.trim());
      if (country) usp.set("country", country);
      if (stage === 2 && minDays > 0) usp.set("minDays", String(minDays));
      const res = await fetch(`/api/campaigns/candidates?${usp}`);
      const json = await res.json();
      setCandidates(json.candidates ?? []);
      setCountries(json.countries ?? []);
      setSelected((prev) => {
        const next = new Set<number>();
        for (const c of json.candidates ?? []) if (prev.has(c.id)) next.add(c.id);
        return next;
      });
    } catch {
      setError("加载名单失败");
    } finally {
      setLoading(false);
    }
  }, [stage, q, minDays, country]);

  useEffect(() => {
    void load();
  }, [load]);

  // 从通讯录「加入群发」跳过来时带着 ?ids=1,2,3
  useEffect(() => {
    if (candidates.length === 0) return;
    const raw = new URLSearchParams(window.location.search).get("ids");
    if (!raw) return;
    const ids = raw.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length === 0) return;
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) if (candidates.some((c) => c.id === id)) next.add(id);
      return next;
    });
    window.history.replaceState({}, "", "/campaigns");
  }, [candidates]);

  const firstSelected = useMemo(
    () => candidates.find((c) => selected.has(c.id)),
    [candidates, selected],
  );

  const vars: Record<string, string> = firstSelected
    ? {
        name: firstSelected.name,
        first_name: firstSelected.name.split(" ")[0]!,
        email: firstSelected.email,
        company: firstSelected.company?.trim() || firstSelected.name || "your team",
        country: firstSelected.country?.trim() || "your market",
        salutation: (firstSelected.salutation ?? "").trim(),
        title: (firstSelected.title ?? "").trim(),
        signature,

      }
    : {name:"Alex",first_name:"Alex",email:"alex@example.org",company:"Northwind Studio",country:"Canada",signature:signature || "Robin Lee",salutation:"",title:""};

  useEffect(() => {
    fetch("/api/settings/signature")
      .then((r) => r.json())
      .then((j) => { setSignature(j.signature ?? ""); setCanSend(j.canSend === true); })
      .catch(() => {});
  }, []);

  // 内置开源编辑器 pell（MIT，5KB）：所见即所得，图片走 CID 内嵌
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      if (!document.querySelector("link[data-pell]")) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = "/vendor/pell.css";
        link.dataset.pell = "1";
        document.head.appendChild(link);
      }
      if (!(window as unknown as { pell?: unknown }).pell) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = "/vendor/pell.js";
          script.onload = () => resolve();
          script.onerror = () => reject(new Error("编辑器加载失败"));
          document.head.appendChild(script);
        });
      }
      if (cancelled || !editorRef.current) return;
      if (editorRef.current.dataset.ready) return;
      editorRef.current.dataset.ready = "1";

      const pell = (window as unknown as { pell: { init: (o: unknown) => void } }).pell;
      const imageAction = {
        name: "image",
        icon: "🖼",
        title: "插入图片",
        result: () => {
          const input = document.createElement("input");
          input.type = "file";
          input.accept = "image/png,image/jpeg,image/webp,image/gif";
          input.onchange = async () => {
            const file = input.files?.[0];
            if (!file) return;
            const fd = new FormData();
            fd.append("file", file);
            const res = await fetch("/api/uploads", { method: "POST", body: fd });
            const json = await res.json().catch(() => ({}));
            if (!res.ok || !json.attachments?.[0]) {
              setError(json.error ?? "图片上传失败");
              return;
            }
            const id = json.attachments[0].id;
            document.execCommand(
              "insertHTML",
              false,
              `<img src="cid:img-${id}@maildesk" style="max-width:100%" alt="">`,
            );
            const el = editorRef.current?.querySelector(".pell-content");
            if (el) {
              setBodyHtml(el.innerHTML);
              setBody(htmlToText(el.innerHTML));
            }
          };
          input.click();
          return true;
        },
      };

      pell.init({
        element: editorRef.current,
        onChange: (html: string) => {
          setBodyHtml(html);
          setBody(htmlToText(html));
        },
        actions: [
          "bold",
          "italic",
          "underline",
          "heading2",
          "ulist",
          "olist",
          "quote",
          "link",
          imageAction,
          "line",
        ],
      });

      const initial = DEFAULT_BODY;
      const content = editorRef.current.querySelector(".pell-content");
      if (content) { content.innerHTML = initial; original.current = content.innerHTML; setReady(true); }
      setBodyHtml(initial);
      setBody(htmlToText(initial));
    };

    void init().catch((e) => setError(e instanceof Error ? e.message : String(e)));

    return () => {
      cancelled = true;
    };
  }, []);

  // 光标在编辑器里就在光标处插入，否则追加到末尾
  function applyTemplate(id: TemplateId) {
    const content = editorRef.current?.querySelector<HTMLElement>(".pell-content");
    if (!content || busy || uploading) return;
    const old = offers[templateId];
    if ((content.innerHTML !== original.current || subject !== old.subject || attachments.length) &&
        !window.confirm("套用模板会替换当前主题、正文并移除已选附件。保留收件人，继续吗？")) return;
    const next = offers[id];
    content.innerHTML = next.html;
    original.current = content.innerHTML;
    setBodyHtml(next.html);
    setBody(htmlToText(next.html));
    setSubject(next.subject);
    if (!name.trim() || name === old.name) setName(next.name);
    setTemplateId(id);
    setAttachments([]);
    setError(null);
  }

  function insertVar(token: string) {
    const content = editorRef.current?.querySelector(".pell-content") as HTMLElement | null;
    if (!content) return;
    content.focus();
    const sel = window.getSelection();
    const inside = sel && sel.rangeCount > 0 && content.contains(sel.anchorNode);
    if (inside) {
      document.execCommand("insertText", false, token);
    } else {
      content.innerHTML += `<p>${token}</p>`;
    }
    setBodyHtml(content.innerHTML);
    setBody(htmlToText(content.innerHTML));
  }

  function toggle(id: number) {    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function uploadFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      for (const f of Array.from(files)) fd.append("file", f);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "上传失败");
      setAttachments((prev) => [...prev, ...json.attachments].slice(0, 3));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  }

  async function send() {
    if (selected.size === 0) return setError("先勾选客户");
    if (!subject.trim() || !name.trim()) return setError("请填写批次名和主题");
    if (!htmlToText(bodyHtml).trim()) return setError("正文不能为空");

    const attText = attachments.length
      ? `\n附件：${attachments.map((a) => a.filename).join("、")}`
      : "\n附件：无";
    if (
      !confirm(
        `即将发送给 ${selected.size} 人\n主题：${subject}${attText}\n\n发送后无法撤回（只能取消还没发出去的）。确定？`,
      )
    ) {
      return;
    }

    setBusy(true);
    setError(null);
    setProgress(null);
    try {
      const create = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          subject,
          bodyText: body,
          bodyHtml,
          recipientIds: [...selected],
          attachmentIds: attachments.map((a) => a.id),
        }),
      });
      const created = await create.json();
      if (!create.ok) throw new Error(created.error ?? "创建批次失败");

      const start = await fetch(`/api/campaigns/${created.id}/start`, { method: "POST" });
      const started = await start.json();
      if (!start.ok) throw new Error(started.error ?? "启动失败");

      for (let i = 0; i < 120; i++) {
        const res = await fetch(`/api/campaigns/${created.id}`);
        const s = await res.json();
        setProgress({ status: s.status, counts: s.counts, total: s.total });
        if (s.status === "done") break;
        await new Promise((r) => setTimeout(r, 1200));
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1>群发</h1>
          <p className="sub" style={{ marginBottom: 14 }}>
            先按条件筛人，勾选或全选，再写模板。发送由后台 worker 逐封执行，AI 自动回复默认关闭。
          </p>
        </div>
        <a className="btn ghost" href="/campaigns/history">
          批次记录
        </a>
      </div>

      <div className="campaign-layout">
        <aside className="panel" style={{ marginBottom: 0 }}>
          <h2>1. 选人</h2>

          <div className="row" style={{ marginBottom: 10 }}>
            <select
              value={stage}
              onChange={(e) => {
                const v = Number(e.target.value);
                setStage(v);
                setMinDays(v === 2 ? 7 : 0);
              }}
              className="select"
            >
              {STAGE_OPTIONS.map((o) => (
                <option key={o.v} value={o.v}>
                  {o.label}
                </option>
              ))}
            </select>
            {stage === 2 ? (
              <select
                value={minDays}
                onChange={(e) => setMinDays(Number(e.target.value))}
                className="select"
                title="只看至少 N 天没回的"
              >
                <option value={0}>不限天数</option>
                <option value={3}>≥ 3 天没回</option>
                <option value={7}>≥ 7 天没回</option>
                <option value={14}>≥ 14 天没回</option>
              </select>
            ) : null}
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="select"
              title="按国家/地区筛"
            >
              <option value="">全部国家</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              className="conv-input"
              style={{ maxWidth: 180 }}
              placeholder="搜索姓名 / 邮箱"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          <div className="row" style={{ marginBottom: 8, justifyContent: "space-between" }}>
            <label style={{ fontSize: 12, display: "flex", gap: 6, alignItems: "center" }}>
              <input
                type="checkbox"
                checked={candidates.length > 0 && selected.size === candidates.length}
                onChange={(e) =>
                  setSelected(e.target.checked ? new Set(candidates.map((c) => c.id)) : new Set())
                }
              />
              全选（{candidates.length}）
            </label>
            <span className="muted" style={{ fontSize: 12 }}>
              已选 {selected.size}
            </span>
          </div>

          <div className="candidate-list">
            {loading ? <div className="muted" style={{ padding: 12 }}>加载中…</div> : null}
            {!loading && candidates.length === 0 ? (
              <div className="muted" style={{ padding: 12, fontSize: 12 }}>
                这个筛选条件下没有可发的客户：可能已回信、7 天内发过、在别的批次里，或已退订
              </div>
            ) : null}
            {candidates.map((c) => (
              <label key={c.id} className="candidate">
                <input
                  type="checkbox"
                  checked={selected.has(c.id)}
                  onChange={() => toggle(c.id)}
                />
                <span className="candidate-main">
                  <span className="candidate-name">{c.name}</span>
                  <span className="candidate-mail">{c.email}</span>
                </span>
                {typeof c.daysSinceSent === "number" ? (
                  <span className="pill muted-pill">
                    {c.everReplied
                      ? `聊过 · ${c.daysSinceSent} 天没动静`
                      : `${c.daysSinceSent} 天未回`}
                  </span>
                ) : null}
                {c.country ? <span className="pill muted-pill">{c.country}</span> : null}
              </label>
            ))}
          </div>
        </aside>

        <section className="panel" style={{ marginBottom: 0 }}>
          <h2>2. 写内容</h2>
          <div className="field" style={{background:"#eff5ff",padding:12,borderRadius:10}}>
            <label htmlFor="manual-template">邮件模板</label>
            <div role="group" aria-label="精选英文模板" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(92px,1fr))",gap:8,margin:"6px 0 12px"}}>
              {featured.map(([id,label,bg,fg])=>(
                <button type="button" key={id} disabled={!ready||busy||uploading} aria-pressed={templateId===id}
                  onClick={()=>applyTemplate(id)} style={{border:templateId===id?"2px solid #2459c4":"2px solid transparent",borderRadius:10,background:"#fff",padding:4,cursor:"pointer",color:"#183149",fontSize:12}}>
                  <span aria-hidden="true" style={{display:"block",padding:"10px 9px",background:bg,borderRadius:6,marginBottom:5}}>
                    {[32,74,53].map((width,i)=><span key={i} style={{display:"block",width:width+"%",height:i===1?5:3,marginTop:i?5:0,borderRadius:2,background:i===0?fg:id==="sample"?"#654538":"#fff",opacity:i===2?.55:1}}/>)}
                  </span>{label}
                </button>
              ))}
            </div>
            <div style={{display:"flex",gap:8}}>
              <select id="manual-template" className="conv-input" style={{flex:1,minWidth:0}} disabled={!ready||busy||uploading}
                value={templateId} onChange={e=>applyTemplate(e.target.value as TemplateId)}>
                {Object.entries(offers).map(([id,t])=><option value={id} key={id}>{t.name}</option>)}
              </select>
              <button className="btn ghost" disabled={!ready||busy||uploading} onClick={()=>applyTemplate(templateId)}>重置模板</button>
            </div>
            <div className="muted" style={{marginTop:6,fontSize:12}}>
              {templateId==="blank"?"自行填写主题和正文，可插入客户变量和图片。":"同批使用同一种语言。可直接修改正文，发送前请核对收件人授权、公司信息及签名。"}
              {" "}<a href="#manual-preview">查看预览 ↓</a>
            </div>
          </div>

          <div className="field">
            <label>批次名（内部用）</label>
            <input className="conv-input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>

          <div className="field">
            <label>主题</label>
            <input className="conv-input" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </div>

          <div className="field">
            <label>
              正文（所见即所得；点下面的变量插入，发给张三就是张三）
            </label>
            <div className="row" style={{ gap: 6, marginBottom: 6, flexWrap: "wrap" }}>
              <span className="muted" style={{ fontSize: 11 }}>插入变量：</span>
              {[
                ["客户姓名", "{{name}}"],
                ["名字", "{{first_name}}"],
                ["公司", "{{company}}"],
                ["国家", "{{country}}"],
                ["签名", "{{signature}}"],
                ["称呼", "{{salutation}}"],
                ["职位", "{{title}}"],
                ["邮箱", "{{email}}"],
              ].map(([label, token]) => (
                <button
                  key={token}
                  type="button"
                  className="btn ghost"
                  style={{ fontSize: 11, padding: "2px 8px" }}
                  onClick={() => insertVar(token)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div ref={editorRef} className="pell-editor" />
            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
              外部图片由对方邮件客户端加载，收件方可能需要允许显示。手动上传的图片会内嵌。
            </div>
          </div>

          <div className="field">
            <label>附件（最多 3 个，单个 ≤10MB；pdf / doc / xls / ppt / 图片 / zip）</label>
            <div className="row" style={{ gap: 8 }}>
              <label className="btn ghost" style={{ cursor: "pointer", fontSize: 12 }}>
                {uploading ? "上传中…" : "添加文件"}
                <input
                  type="file"
                  multiple
                  style={{ display: "none" }}
                  onChange={(e) => void uploadFiles(e.target.files)}
                />
              </label>
              {attachments.map((a) => (
                <span key={a.id} className="att-chip">
                  📎 {a.filename}
                  <span className="att-size">{Math.round(a.size / 1024)} KB</span>
                  <button
                    type="button"
                    className="att-remove"
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                    aria-label="移除"
                  >
                    ×
                  </button>
                </span>
              ))}
              {attachments.length === 0 ? (
                <span className="muted" style={{ fontSize: 11.5 }}>
                  不选也可以直接发
                </span>
              ) : null}
            </div>
          </div>

          <div className="preview" id="manual-preview">
            <div className="preview-head">预览 — 发给 {selected.size ? firstSelected?.email : "（未选人，仅示例）"}</div>
            <div className="preview-subject">{render(subject, vars)}</div>
            <div
              className="preview-body"
              dangerouslySetInnerHTML={{ __html: cidToPreview(sanitizeEmailHtml(renderHtml(bodyHtml, vars))) }}
            />
          </div>

          {error ? <p className="err">{error}</p> : null}

          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn" onClick={() => void send()} disabled={!canSend || busy || selected.size === 0 || !htmlToText(bodyHtml).trim()}>
              {busy ? "发送中…" : `发送给 ${selected.size} 人`}
            </button>
            {!canSend && <small className="muted">仅预览。请在配置向导中检查发信设置和发送开关。</small>}
            {progress ? (
              <span className="muted" style={{ fontSize: 12 }}>
                {progress.status === "done" ? "已完成" : "进行中"} · 成功 {progress.counts.sent ?? 0} / 共{" "}
                {progress.total} · 失败 {progress.counts.failed ?? 0} · 跳过{" "}
                {progress.counts.skipped ?? 0}
              </span>
            ) : null}
          </div>
        </section>
      </div>
    </>
  );
}
