import SuppressionManager from "@/components/SuppressionManager";
import { prisma } from "@/lib/db";
import { getUnsubConfig } from "@/lib/unsub-config";
import UnsubSettings from "@/components/UnsubSettings";
import MailSettings from "@/components/MailSettings";
import AiModeSettings from "@/components/AiModeSettings";
import AiKeySettings from "@/components/AiKeySettings";
import { getAiMode } from "@/lib/ai/mode";
import { maskedConfig } from "@/lib/app-config";
import { BACKUP_DIR } from "@/lib/config";
import { readdir, stat } from "node:fs/promises";

export const dynamic = "force-dynamic";

function Status({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={`badge ${ok ? "s5" : "s6"}`} style={{ marginLeft: 8 }}>
      {ok ? "已配置" : "未配置"}
    </span>
  );
}

export default async function SettingsPage() {
  const mail = maskedConfig();
  const aiMode = await getAiMode();
  const smtp = Boolean(mail.smtp.host && mail.smtp.user);
  const imap = Boolean(mail.imap.host && mail.imap.user);
  const ai = mail.ai.hasKey;
  const unsub = await getUnsubConfig();


  const [aiProcessing, aiTimedOut, sending, pendingMails, unknownMails, cursor, heartbeat] = await Promise.all([
    prisma.thread.count({ where: { stage: 3, closedAt: null } }),
    prisma.thread.count({
      where: { stage: 3, closedAt: null, aiDeadlineAt: { lt: new Date() } },
    }),
    prisma.campaign.count({ where: { status: "sending" } }),
    prisma.campaignRecipient.count({ where: { status: { in: ["pending", "sending"] } } }),
    prisma.campaignRecipient.count({ where: { status: "unknown" } }),
    prisma.setting.findUnique({ where: { key: "imap:INBOX" } }),
    prisma.setting.findUnique({ where: { key: "worker:heartbeat" } }),
  ]);
  const uid = (cursor?.value as { lastUid?: number } | undefined)?.lastUid ?? 0;
  const beatAt = (heartbeat?.value as { at?: string } | undefined)?.at;
  const beatAge = beatAt ? Math.round((Date.now() - new Date(beatAt).getTime()) / 1000) : null;

  const exportDirs = await readdir(BACKUP_DIR, { withFileTypes: true }).catch(() => []);
  let lastBackup: Date | null = null;
  for (const d of exportDirs) {
    if (!d.isDirectory() || !/^export-\d{14}$/.test(d.name)) continue;
    const st = await stat(`${BACKUP_DIR}/${d.name}`).catch(() => null);
    if (st && (!lastBackup || st.mtime > lastBackup)) lastBackup = st.mtime;
  }

  const runtime: Array<[string, string, string]> = [
    ["AI 正在处理", String(aiProcessing), "客户刚来信、AI 正在判定（几秒后自动转「等客户」或「待人工」）"],
    ["AI 处理超时", String(aiTimedOut), "超过 45 秒还没出结果，worker 会自动转人工"],
    ["发送中批次", String(sending), "worker 正在逐封发送的批次"],
    ["待发送邮件", String(pendingMails), "队列里还没发出去的收件人"],
    ["待确认发送", String(unknownMails), unknownMails > 0 ? "有发送结果不明的邮件，请人工核对已发送箱后标记已发/没发" : "没有结果不明的发送"],
    ["最近备份", lastBackup ? lastBackup.toLocaleString("zh-CN") : "没有", lastBackup ? "定时任务每天 02:00 生成带校验和的导出包" : "还没有备份，联系管理员"],
    ["IMAP 游标", String(uid), "已处理到第几封（内部用）"],
    [
      "worker 心跳",
      beatAge === null ? "从未" : `${beatAge} 秒前`,
      beatAge !== null && beatAge < 120 ? "正常" : "超过 2 分钟没心跳，检查 worker 是否在跑",
    ],
  ];

  const rows: Array<[string, boolean, string]> = [
    ["发信 SMTP", smtp, "配置后 M1-b 群发可用"],
    ["收信 IMAP", imap, "配置后 M2 自动收信"],
    ["AI 判定", ai, "配置后 M3 自动回复"],
    ["退订方式", unsub.enabled, unsub.enabled ? "客户回复退订关键词会自动拉黑并关闭客户" : "自动处理已关闭（退订只会当普通来信）"],
  ];

  return (
    <>
      <h1>设置</h1>
      <p className="sub">
        单人使用，暂时没有登录。下面只显示「配没配」，不显示密钥内容。
      </p>

      <div className="panel">
        <h2>连通性</h2>
        <table>
          <tbody>
            {rows.map(([label, ok, hint]) => (
              <tr key={label}>
                <td style={{ width: 140, fontWeight: 600 }}>
                  {label}
                  <Status ok={ok} label={label} />
                </td>
                <td className="muted">{hint}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2>AI 模式</h2>
        <AiModeSettings initial={aiMode} />
      </div>

      <div className="panel">
        <h2>AI 配置（DeepSeek）</h2>
        <AiKeySettings initial={mail.ai} />
      </div>

      <div className="panel">
        <h2>退订设置</h2>
        <UnsubSettings
          initial={{ enabled: unsub.enabled, hint: unsub.hint, keywords: unsub.keywords }}
        />
      </div>

      <div className="panel">
        <h2>运行状态（内部）</h2>
        <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
          这些是系统自动流转的中间状态，不占会话列表，放这里看就行。
        </p>
        <table>
          <tbody>
            {runtime.map(([label, value, hint]) => (
              <tr key={label}>
                <td style={{ width: 140, fontWeight: 600 }}>{label}</td>
                <td style={{ width: 60 }} className="mono">
                  {value}
                </td>
                <td className="muted">{hint}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="panel">
        <h2>退订 / 黑名单</h2>
        <p className="muted" style={{ fontSize: 12.5 }}>退订、硬退、手动加入的地址统一在 <a className="link" href="/suppressions">退订名单</a> 管理（可搜索、导出、移除）。</p>
      </div>

      <div className="panel">
        <h2>数据与安全</h2>
        <ul className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9, fontSize: 12.5 }}>
          <li>数据层：PostgreSQL + Prisma，状态迁移统一走 transit()（CAS + 流水）</li>
          <li>本地单用户使用：只监听 127.0.0.1，不要直接暴露到公网</li>
          <li>SMTP / IMAP 密码目前存在本机配置文件里（加密存储与迁移口令待做）</li>
          <li>退订：客户回复「我要退订」→ 自动进黑名单 + 会话关闭，之后所有群发都会跳过他</li>
        </ul>
      </div>
    </>
  );
}
