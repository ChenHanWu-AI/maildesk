import Link from "next/link";
import {
  listConversations,
  getConversation,
  bucketCounts,
  type ConversationMode,
} from "@/lib/repo";
import { STAGE_LABEL, type CustomerStage } from "@/lib/stage";
import { formatConvTime, formatClock } from "@/lib/format";
import StageSelect from "@/components/StageSelect";
import ReplyBox from "@/components/ReplyBox";
import ClearChat from "@/components/ClearChat";
import DraftBox from "@/components/DraftBox";
import { smtpConfigured } from "@/lib/mail/send";
import MarkRead from "@/components/MarkRead";
import AutoRefresh from "@/components/AutoRefresh";
import NoteEditor from "@/components/NoteEditor";

export const dynamic = "force-dynamic";

export default async function ChatPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string; q?: string; stage?: string; mode?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const stageParam = sp.stage ? Number(sp.stage) : undefined;
  const pageParam = sp.page ? Number(sp.page) : 1;
  const mode =
    sp.mode === "ai" || sp.mode === "waiting" || sp.mode === "drafts" ? (sp.mode as ConversationMode) : undefined;

  const [conv, counts] = await Promise.all([
    listConversations({ q: q || undefined, mode, stage: stageParam, page: pageParam }),
    bucketCounts(q || undefined),
  ]);
  const manual = stageParam === 4 && !mode;
  // Keep the current page stable and show actual enquiries before delivery notices.
  const conversations = manual ? [...conv.rows].sort((a,b) =>
    Number(!!a.aiNote?.startsWith("退信未送达")) - Number(!!b.aiNote?.startsWith("退信未送达"))
  ) : conv.rows;

  const selectedId = sp.c ? Number(sp.c) : conversations[0]?.customerId;
  const detail = selectedId ? await getConversation(selectedId) : null;

  const returned = detail?.threads[0]?.aiNote?.startsWith("退信未送达");
  const link = (params: { stage?: string; mode?: string; c?: number; page?: number }) => {
    const usp = new URLSearchParams();
    if (q) usp.set("q", q);
    if (params.stage) usp.set("stage", params.stage);
    if (params.mode) usp.set("mode", params.mode);
    if (params.c) usp.set("c", String(params.c));
    if (params.page && params.page > 1) usp.set("page", String(params.page));
    const s = usp.toString();
    return s ? `/?${s}` : "/";
  };

  const current = mode ? `mode:${mode}` : stageParam ? `stage:${stageParam}` : "all";

  const chips: Array<{ key: string; label: string; n: number; href: string }> = [
    { key: "all", label: "全部", n: counts.total, href: link({}) },
    { key: "stage:4", label: "待人工", n: counts.human, href: link({ stage: "4" }) },
    { key: "mode:drafts", label: "草稿", n: counts.drafts, href: link({ mode: "drafts" }) },
    { key: "mode:ai", label: "AI 托管", n: counts.aiManaged, href: link({ mode: "ai" }) },
    {
      key: "mode:waiting",
      label: "已发送·待回",
      n: counts.sentWaiting,
      href: link({ mode: "waiting" }),
    },
    { key: "stage:1", label: "未发送", n: counts.blank, href: link({ stage: "1" }) },
    { key: "stage:6", label: "关闭", n: counts.closed, href: link({ stage: "6" }) },
  ];

  return (
    <>
      <h1>会话</h1>
      <AutoRefresh seconds={30} />
      <p className="sub">
        一个客户一条会话。「AI 托管」= AI 在跟这条，客户回信仍由 AI 先答。
      </p>

      <div className="chat">
        <aside className="conv-list">
          <form className="conv-search" action="/" method="get">
            {sp.stage ? <input type="hidden" name="stage" value={sp.stage} /> : null}
            {sp.mode ? <input type="hidden" name="mode" value={sp.mode} /> : null}
            <input
              name="q"
              defaultValue={q}
              placeholder="搜索姓名 / 邮箱 / 公司"
              className="conv-input"
            />
          </form>

          <div className="chips">
            {chips.map((f) => (
              <a
                key={f.key}
                href={f.href}
                aria-current={current === f.key ? "page" : undefined}
                className={`chip ${current === f.key ? "on" : ""}`}
              >
                {f.label} {f.n}
              </a>
            ))}
          </div>

          <div className="conv-items">
            {conversations.map((c) => (
              <a
                key={c.customerId}
                href={link({ stage: sp.stage, mode: sp.mode, c: c.customerId })}
                className={`conv-item ${c.customerId === selectedId ? "on" : ""}`}
              >
                <div className="avatar">{(c.name || c.email).slice(0, 1).toUpperCase()}</div>
                <div className="conv-main">
                  <div className="conv-top">
                    <span className="conv-name">{c.name}</span>
                    <span className="conv-time">{formatConvTime(c.lastActivity)}</span>
                  </div>
                  <div className="conv-snippet">
                    {c.unread > 0 ? <span className="unread-dot" /> : null}
                    {c.lastIsAi ? <span className="ai-chip">AI</span> : null}
                    {c.aiNote?.startsWith("退信未送达") ? c.aiNote : c.snippet}
                  </div>
                  <div className="conv-tags">
                    <span className={`pill s${c.stage}`}>
                      {c.stage === 4 && c.aiNote?.startsWith("退信未送达") ? "退信待核查" : c.stage === 4 && c.hasReply && c.waitingOn !== "customer" ? "客户已回复" : c.stage === 2 && !c.hasReply ? "已发送·待回" : STAGE_LABEL[c.stage]}
                    </span>
                    {c.stage === 2 && !c.hasReply && typeof c.daysSinceSent === "number" && c.daysSinceSent >= 1 ? (
                      <span className="pill muted-pill">{c.daysSinceSent} 天未回</span>
                    ) : null}
                    {c.stage === 4 && c.waitingOn === "customer" ? (
                      <span className="pill muted-pill">已回·等客户</span>
                    ) : null}
                    {c.country ? <span className="pill muted-pill">{c.country}</span> : null}
                  </div>
                </div>
              </a>
            ))}
            {conversations.length === 0 ? (
              <div className="muted" style={{ padding: 16, fontSize: 12 }}>
                没有匹配的会话
              </div>
            ) : null}
          </div>

          {conv.totalPages > 1 ? (
            <div className="conv-pager">
              {conv.page > 1 ? (
                <Link href={link({ stage: sp.stage, mode: sp.mode, page: conv.page - 1 })}>
                  上一页
                </Link>
              ) : (
                <span className="muted">上一页</span>
              )}
              <span className="muted">
                {conv.page} / {conv.totalPages}（共 {conv.total}）
              </span>
              {conv.page < conv.totalPages ? (
                <Link href={link({ stage: sp.stage, mode: sp.mode, page: conv.page + 1 })}>
                  下一页
                </Link>
              ) : (
                <span className="muted">下一页</span>
              )}
            </div>
          ) : null}
        </aside>

        <section className="chat-panel">
          {!detail ? (
            <div className="empty-chat">从左边选一个客户</div>
          ) : (
            <>
              <div className="chat-head">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>
                    {detail.customer.name}
                    <span className="muted" style={{ fontWeight: 400, fontSize: 12, marginLeft: 8 }}>
                      {detail.customer.email}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    {[detail.customer.company, detail.customer.country, detail.customer.source]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                  <NoteEditor customerId={detail.customer.id} note={detail.customer.note} />
                </div>
                <div style={{ width: 130 }}>
                  <StageSelect
                    customerId={detail.customer.id}
                    stage={detail.customer.stage}
                    hasOpenThreads={detail.threads.length > 0}
                    hasReply={detail.messages.some((m) => m.direction === "in")}
                    aiEnabled={detail.threads[0]?.aiEnabled ?? true}
                  />
                  <ClearChat customerId={detail.customer.id} />
                </div>
              </div>

              {detail.threads[0]?.aiNote ? (
                <div className="note-banner">{returned ? "" : "转人工原因 · "}{detail.threads[0].aiNote}</div>
              ) : null}

              <div className="chat-body">
                {detail.messages.length === 0 ? (
                  <div className="empty-chat">还没有往来邮件，群发后这里会出现记录</div>
                ) : (
                  detail.messages.map((m) => (
                    <div key={m.id} className={`bubble ${m.direction === "in" ? "in" : "out"}`}>
                      {m.bodyText}
                      {m.attachments?.length ? (
                        <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 6 }}>
                          {m.attachments.map((a) => (
                            <a
                              key={a.id}
                              href={`/api/attachments/${a.id}`}
                              className={`att-chip ${m.direction === "out" ? "on-blue" : ""}`}
                              download
                            >
                              📎 {a.filename}
                              <span className="att-size">{Math.round(a.size / 1024)} KB</span>
                            </a>
                          ))}
                        </div>
                      ) : null}
                      <div className="meta">
                        {m.isAi ? <span className="ai-chip">AI 回复</span> : null}
                        {m.rawPath ? (
                          <a
                            className="link"
                            href={`/api/messages/${m.id}/raw`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ fontSize: 11, marginRight: 8 }}
                          >
                            原文
                          </a>
                        ) : null}
                        {formatClock(m.createdAt.toISOString())}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <DraftBox drafts={detail.drafts ?? []} />
              <ReplyBox customerId={detail.customer.id} />
              {/* 只有用户明确点了某个会话（URL 带 c）才算已读，避免一打开全被标已读 */}
              {sp.c ? <MarkRead customerId={detail.customer.id} /> : null}
              <div className="chat-hint">
                {returned ? "上次投递失败，请先核查地址和退信原因。" : detail.customer.stage === 4
                  ? detail.threads[0]?.aiNote
                    ? `待人工处理 · ${detail.threads[0].aiNote.slice(0, 60)}`
                    : "这条会话在你手上，回完仍会留在这里；想让 AI 接，在右上角选「AI 托管」。"
                  : detail.customer.stage === 3
                    ? "AI 正在处理这条会话。"
                    : detail.customer.stage === 2
                      ? detail.messages.some((m) => m.direction === "in")
                          ? "AI 托管中：客户来信 AI 会先代你答，答不了转给你。"
                          : "已发出，等客户回信；客户一回信，AI 会先代你答。"
                      : detail.customer.stage === 1 && detail.messages.length === 0
                        ? "还没发过邮件，可以加入群发。"
                        : detail.customer.stage === 1
                          ? "已恢复为未发送（历史记录保留），可以重新加入群发。"
                          : ""}
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
