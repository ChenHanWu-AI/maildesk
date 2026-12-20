import Link from "next/link";
import { maskedConfig } from "@/lib/app-config";
import { getAiMode } from "@/lib/ai/mode";
import { getKb } from "@/lib/kb";
import { prisma } from "@/lib/db";
import { BACKUP_DIR } from "@/lib/config";
import { readdir, stat } from "node:fs/promises";
import MailSettings from "@/components/MailSettings";
import AiModeSettings from "@/components/AiModeSettings";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const mail = maskedConfig();
  const aiMode = await getAiMode();
  const kb = await getKb();
  const exportDirs = await readdir(BACKUP_DIR, { withFileTypes: true }).catch(() => []);
  let lastBackup: Date | null = null;
  for (const d of exportDirs) {
    if (!d.isDirectory() || !/^export-\d{14}$/.test(d.name)) continue;
    const st = await stat(`${BACKUP_DIR}/${d.name}`).catch(() => null);
    if (st && (!lastBackup || st.mtime > lastBackup)) lastBackup = st.mtime;
  }
  const backupOk = Boolean(lastBackup && Date.now() - lastBackup.getTime() < 7 * 86_400_000);

  const [customers, messages, campaigns] = await Promise.all([
    prisma.customer.count({ where: { deletedAt: null } }),
    prisma.message.count(),
    prisma.campaign.count(),
  ]);

  const steps = [
    {
      done: Boolean(mail.smtp.host && mail.smtp.user && mail.smtp.hasPass),
      title: "发信 SMTP",
      desc: "填发件邮箱、密码/授权码，点「测试连接」",
      href: "#mail",
    },
    {
      done: Boolean(mail.imap.host && mail.imap.user && mail.imap.hasPass),
      title: "收信 IMAP",
      desc: "同一组账号，用来收客户回信",
      href: "#mail",
    },
    {
      done: mail.ai.hasKey,
      title: "AI Key（可选）",
      desc: "不填也能群发和收信，只是 AI 不会代答",
      href: "#mail",
    },
    {
      done: Boolean(mail.signature.trim()),
      title: "邮件签名",
      desc: "AI 回复和人工回复都会带这段",
      href: "#mail",
    },
    {
      done: kb.trim().length > 0,
      title: "知识库",
      desc: "AI 只依据它回答；没有知识库，AI 一律转人工",
      href: "#kb",
    },
    {
      done: backupOk,
      title: "数据与备份",
      desc: backupOk
        ? `最近备份 ${lastBackup?.toLocaleString("zh-CN")}；已有 ${customers} 客户 / ${messages} 邮件 / ${campaigns} 批次`
        : `还没有可用的导出备份；已有 ${customers} 客户 / ${messages} 邮件 / ${campaigns} 批次`,
      href: "#backup",
    },
  ];
  const required = steps.filter((s) => !s.title.includes("可选"));
  const doneCount = required.filter((s) => s.done).length;

  return (
    <>
      <h1>配置向导</h1>
      <p className="sub">
        在一台新电脑上，按顺序把这 {required.length} 步配完就能用（AI Key 可选，不计入）。已配置 {doneCount}/{required.length}。
      </p>

      <div className="panel">
        <h2>完成度</h2>
        <div style={{ display: "grid", gap: 8 }}>
          {steps.map((s, i) => (
            <a key={s.title} href={s.href} style={{ textDecoration: "none", color: "inherit" }}>
              <div
                style={{
                  display: "flex",
                  gap: 10,
                  alignItems: "center",
                  padding: "6px 0",
                  borderBottom: "1px solid #f1f5f9",
                }}
              >
                <span className={`badge ${s.done ? "s2" : "s6"}`}>{s.done ? "已完成" : "待配置"}</span>
                <span style={{ fontWeight: 600, fontSize: 13 }}>
                  {i + 1}. {s.title}
                </span>
                <span className="muted" style={{ fontSize: 12 }}>{s.desc}</span>
              </div>
            </a>
          ))}
        </div>
      </div>

      <div className="panel" id="mail">
        <h2>1–4. 邮箱、签名、AI Key</h2>
        <MailSettings initial={mail} />
      </div>

      <div className="panel">
        <h2>AI 怎么回</h2>
        <AiModeSettings initial={aiMode} />
      </div>

      <div className="panel" id="kb">
        <h2>5. 知识库</h2>
        <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
          当前知识库 {kb.trim().length} 字。AI 只依据这里的内容回答；它没有的，一律转人工，不会编。
        </p>
        <Link className="btn ghost" href="/kb">去编辑知识库</Link>
      </div>

      <div className="panel" id="backup">
        <h2>本地单人版</h2>
        <p>通过 Docker Compose 启动数据库和页面后，在本页配置邮箱。真实发信和 AI 自动回复默认关闭。</p>
        <p>启用发信前请确认收件人已授权，并核对发件人、签名和退订方式。配置改变后请按 README.md 重启后台。</p>
        <p>请同时备份数据库和数据目录。不要将管理页面暴露到公网。</p>
      </div>
    </>
  );
}
