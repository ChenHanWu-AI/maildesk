"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Masked {
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    fromEmail: string;
    fromName: string;
    hasPass: boolean;
  };
  imap: { host: string; port: number; secure: boolean; user: string; hasPass: boolean };
  ai: { baseUrl: string; model: string; hasKey: boolean };
  signature: string;
  storage: string;
}

const PRESETS = [
  { name: "腾讯企业邮", smtpHost: "smtp.exmail.qq.com", smtpPort: 465, imapHost: "imap.exmail.qq.com", imapPort: 993 },
  { name: "阿里企业邮", smtpHost: "smtp.qiye.aliyun.com", smtpPort: 465, imapHost: "imap.qiye.aliyun.com", imapPort: 993 },
  { name: "Gmail（应用专用密码）", smtpHost: "smtp.gmail.com", smtpPort: 465, imapHost: "imap.gmail.com", imapPort: 993 },
  { name: "Outlook（应用专用密码）", smtpHost: "smtp-mail.outlook.com", smtpPort: 587, imapHost: "outlook.office365.com", imapPort: 993 },
];

export default function MailSettings({ initial }: { initial: Masked }) {
  const router = useRouter();
  const [smtp, setSmtp] = useState({
    host: initial.smtp.host,
    port: String(initial.smtp.port),
    secure: initial.smtp.secure,
    user: initial.smtp.user,
    pass: "",
    fromEmail: initial.smtp.fromEmail,
    fromName: initial.smtp.fromName,
  });
  const [imap, setImap] = useState({
    host: initial.imap.host,
    port: String(initial.imap.port),
    secure: initial.imap.secure,
    user: initial.imap.user,
    pass: "",
  });
  const [ai, setAi] = useState({
    baseUrl: initial.ai.baseUrl,
    model: initial.ai.model,
    apiKey: "",
  });
  const [signature, setSignature] = useState(initial.signature);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [test, setTest] = useState<string | null>(null);

  // 按邮箱域名自动识别常见服务商
  function inferByEmail(email: string) {
    const domain = email.split("@")[1]?.toLowerCase() ?? "";
    const map: Record<string, { smtp: string; imap: string; port?: number }> = {
      "gmail.com": { smtp: "smtp.gmail.com", imap: "imap.gmail.com" },
      "googlemail.com": { smtp: "smtp.gmail.com", imap: "imap.gmail.com" },
      "outlook.com": { smtp: "smtp-mail.outlook.com", imap: "outlook.office365.com", port: 587 },
      "hotmail.com": { smtp: "smtp-mail.outlook.com", imap: "outlook.office365.com", port: 587 },
      "live.com": { smtp: "smtp-mail.outlook.com", imap: "outlook.office365.com", port: 587 },
      "qq.com": { smtp: "smtp.qq.com", imap: "imap.qq.com" },
      "163.com": { smtp: "smtp.163.com", imap: "imap.163.com" },
      "126.com": { smtp: "smtp.126.com", imap: "imap.126.com" },
      "aliyun.com": { smtp: "smtp.aliyun.com", imap: "imap.aliyun.com" },
    };
    const hit = map[domain];
    if (!hit) return;
    setSmtp((s) => (s.host ? s : { ...s, host: hit.smtp, port: String(hit.port ?? 465), secure: (hit.port ?? 465) === 465 }));
    setImap((s) => (s.host ? s : { ...s, host: hit.imap, port: "993", secure: true }));
  }

  function applyPreset(name: string) {
    const p = PRESETS.find((x) => x.name === name);
    if (!p) return;
    setSmtp((s) => ({ ...s, host: p.smtpHost, port: String(p.smtpPort), secure: p.smtpPort === 465 }));
    setImap((s) => ({ ...s, host: p.imapHost, port: String(p.imapPort), secure: true }));
  }

  async function save() {
    setBusy("save");
    setMsg(null);
    try {
      const res = await fetch("/api/settings/mail", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          smtp: { ...smtp, port: Number(smtp.port) },
          imap: { ...imap, port: Number(imap.port) },
          ai,
          signature,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "保存失败");
      setMsg("已保存，下一封信生效");
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function runTest() {
    setBusy("test");
    setTest("测试中…");
    try {
      const res = await fetch("/api/settings/mail/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          smtp: { ...smtp, port: Number(smtp.port) },
          imap: { ...imap, port: Number(imap.port) },
        }),
      });
      const json = await res.json();
      setTest(
        [
          `发信：${json.smtp?.ok ? "通" : "失败"}${json.smtp?.error && !json.smtp.ok ? "（" + json.smtp.error + "）" : ""}`,
          `收信：${json.imap?.ok ? "通" : "失败"}${json.imap?.error && !json.imap.ok ? "（" + json.imap.error + "）" : ""}`,
        ].join(" ｜ "),
      );
    } catch (e) {
      setTest(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="field">
        <label>服务商预设</label>
        <select className="conv-input" defaultValue="" onChange={(e) => applyPreset(e.target.value)}>
          <option value="">选择后自动填主机和端口</option>
          {PRESETS.map((p) => (
            <option key={p.name} value={p.name}>{p.name}</option>
          ))}
        </select>
      </div>

      <h3 style={{ fontSize: 13, margin: "12px 0 6px" }}>发信 SMTP</h3>
      <div className="row" style={{ gap: 8 }}>
        <input className="conv-input" placeholder="SMTP 主机" value={smtp.host} onChange={(e) => setSmtp({ ...smtp, host: e.target.value })} />
        <input className="conv-input" style={{ width: 90 }} placeholder="端口" value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: e.target.value })} />
        <label style={{ fontSize: 12, whiteSpace: "nowrap" }}>
          <input type="checkbox" checked={smtp.secure} onChange={(e) => setSmtp({ ...smtp, secure: e.target.checked })} /> SSL
        </label>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 6 }}>
        <input className="conv-input" placeholder="账号" value={smtp.user} onChange={(e) => setSmtp({ ...smtp, user: e.target.value })} />
        <input className="conv-input" type="password" placeholder={initial.smtp.hasPass ? "已保存，留空不改" : "密码/授权码"} value={smtp.pass} onChange={(e) => setSmtp({ ...smtp, pass: e.target.value })} />
      </div>
      <div className="row" style={{ gap: 8, marginTop: 6 }}>
        <input className="conv-input" placeholder="发件地址" value={smtp.fromEmail} onChange={(e) => setSmtp({ ...smtp, fromEmail: e.target.value })}
        onBlur={(e) => inferByEmail(e.target.value)} />
        <input className="conv-input" placeholder="发件人名称" value={smtp.fromName} onChange={(e) => setSmtp({ ...smtp, fromName: e.target.value })} />
      </div>

      <h3 style={{ fontSize: 13, margin: "14px 0 6px" }}>收信 IMAP</h3>
      <div className="row" style={{ gap: 8 }}>
        <input className="conv-input" placeholder="IMAP 主机" value={imap.host} onChange={(e) => setImap({ ...imap, host: e.target.value })} />
        <input className="conv-input" style={{ width: 90 }} placeholder="端口" value={imap.port} onChange={(e) => setImap({ ...imap, port: e.target.value })} />
        <label style={{ fontSize: 12, whiteSpace: "nowrap" }}>
          <input type="checkbox" checked={imap.secure} onChange={(e) => setImap({ ...imap, secure: e.target.checked })} /> SSL
        </label>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 6 }}>
        <input className="conv-input" placeholder="账号" value={imap.user} onChange={(e) => setImap({ ...imap, user: e.target.value })} />
        <input className="conv-input" type="password" placeholder={initial.imap.hasPass ? "已保存，留空不改" : "密码/授权码"} value={imap.pass} onChange={(e) => setImap({ ...imap, pass: e.target.value })} />
      </div>

      <h3 style={{ fontSize: 13, margin: "14px 0 6px" }}>AI（可选）</h3>
      <div className="row" style={{ gap: 8 }}>
        <input className="conv-input" placeholder="API Base URL" value={ai.baseUrl} onChange={(e) => setAi({ ...ai, baseUrl: e.target.value })} />
        <input className="conv-input" style={{ width: 160 }} placeholder="模型" value={ai.model} onChange={(e) => setAi({ ...ai, model: e.target.value })} />
      </div>
      <input
        className="conv-input"
        style={{ marginTop: 6 }}
        type="password"
        placeholder={initial.ai.hasKey ? "已保存，留空不改" : "API Key"}
        value={ai.apiKey}
        onChange={(e) => setAi({ ...ai, apiKey: e.target.value })}
      />

      <h3 style={{ fontSize: 13, margin: "14px 0 6px" }}>签名</h3>
      <textarea className="conv-input" rows={3} value={signature} onChange={(e) => setSignature(e.target.value)} />

      <div className="row" style={{ gap: 8, marginTop: 10, alignItems: "center" }}>
        <button className="btn" onClick={() => void save()} disabled={busy !== null}>
          {busy === "save" ? "保存中…" : "保存"}
        </button>
        <button className="btn ghost" onClick={() => void runTest()} disabled={busy !== null}>
          {busy === "test" ? "测试中…" : "测试连接"}
        </button>
        <span className="muted" style={{ fontSize: 12 }}>配置存于：{initial.storage}</span>
      </div>
      {msg ? <p className="muted" style={{ fontSize: 12 }}>{msg}</p> : null}
      {test ? <p className="muted" style={{ fontSize: 12 }}>{test}</p> : null}
      <p className="muted" style={{ fontSize: 11.5, lineHeight: 1.6, marginTop: 6 }}>
        密码留空表示保持原值；要清空请告诉我加"清空密码"按钮。Gmail/Outlook 需要先开两步验证并生成"应用专用密码"。
      </p>
    </div>
  );
}
