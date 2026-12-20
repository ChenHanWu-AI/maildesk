/**
 * 数据访问层（M1：Prisma / PostgreSQL）
 *
 * 页面和 API 只调这里，不直接碰 prisma，方便后面加缓存/事务/审计。
 */
import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import type { CustomerRecord } from "./domain";
import { STAGE, type CustomerStage } from "./stage";
import { transitCustomer } from "./transit";

function mapCustomer(row: {
  id: number;
  email: string;
  name: string | null;
  address: string | null;
  country: string | null;
  company: string | null;
  source: string | null;
  tags: string[];
  stage: number;
  createdAt: Date;
  lastSentAt: Date | null;
  threads: Array<{
    id: number;
    customerId: number;
    subject: string | null;
    stage: number;
    aiNote: string | null;
    unread: number;
    lastInboundAt: Date | null;
  }>;
}): CustomerRecord {
  return {
    id: row.id,
    email: row.email,
    name: row.name ?? "",
    address: row.address ?? "",
    country: row.country,
    company: row.company ?? "",
    source: row.source ?? "",
    tags: row.tags,
    stage: row.stage as CustomerStage,
    createdAt: row.createdAt.toISOString(),
    lastSentAt: row.lastSentAt ? row.lastSentAt.toISOString() : null,
    threads: row.threads.map((t) => ({
      id: t.id,
      customerId: t.customerId,
      subject: t.subject ?? "",
      stage: t.stage as 2 | 3 | 4,
      aiNote: t.aiNote,
      unread: t.unread,
      lastActivity: (t.lastInboundAt ?? row.createdAt).toISOString(),
    })),
  };
}

export async function listCustomers(): Promise<CustomerRecord[]> {
  const rows = await prisma.customer.findMany({
    where: { deletedAt: null },
    include: { threads: { where: { closedAt: null }, orderBy: { updatedAt: "desc" } } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(mapCustomer);
}

export async function existingEmails(): Promise<Set<string>> {
  // 软删的客户不算"已存在"：重新导入时应该能恢复，而不是被判重复
  const rows = await prisma.customer.findMany({
    where: { deletedAt: null },
    select: { email: true },
  });
  return new Set(rows.map((r) => r.email));
}

export async function suppressedEmails(): Promise<Set<string>> {
  const rows = await prisma.suppression.findMany({ select: { email: true } });
  return new Set(rows.map((r) => r.email));
}

export async function stats() {
  const [grouped, needsHuman, pendingReply, total] = await Promise.all([
    prisma.customer.groupBy({
      by: ["stage"],
      where: { deletedAt: null },
      _count: { _all: true },
    }),
    prisma.thread.count({
      where: { stage: STAGE.HUMAN, closedAt: null, customer: { deletedAt: null } },
    }),
    prisma.customer.count({ where: { stage: STAGE.WAITING, deletedAt: null } }),
    prisma.customer.count({ where: { deletedAt: null } }),
  ]);

  const byStage: Record<number, number> = {};
  for (const g of grouped) byStage[g.stage] = g._count._all;

  return { total, byStage, needsHuman, pendingReply };
}

export async function addCustomers(
  rows: Array<{
    email: string;
    name: string;
    address: string;
    company: string;
    country?: string | null;
  }>,
  source: string,
  counts: { total?: number; invalid?: number; suppressed?: number } = {},
): Promise<number> {
  if (rows.length === 0) return 0;

  const batch = await prisma.importBatch.create({
    data: {
      filename: source,
      total: counts.total ?? rows.length,
      success: 0,
      invalid: counts.invalid ?? 0,
      suppressed: counts.suppressed ?? 0,
    },
  });

  const result = await prisma.customer.createMany({
    data: rows.map((r) => ({
      email: r.email,
      name: r.name,
      address: r.address,
      company: r.company,
      country: r.country ?? null,
      source,
      importBatchId: batch.id,
      stage: STAGE.BLANK,
    })),
    skipDuplicates: true,
  });

  // 命中"已软删"的客户：恢复并更新字段，而不是又被跳过
  const emails = rows.map((r) => r.email);
  const deleted = await prisma.customer.findMany({
    where: { email: { in: emails }, deletedAt: { not: null } },
    select: { id: true, email: true },
  });
  let restored = 0;
  for (const d of deleted) {
    const row = rows.find((r) => r.email === d.email);
    if (!row) continue;
    const current = await prisma.customer.findUnique({
      where: { id: d.id },
      select: { name: true, address: true, company: true, country: true },
    });
    // 只补空值：手工改过的姓名/公司/国家不能被重新导入覆盖
    await prisma.customer.update({
      where: { id: d.id },
      data: {
        deletedAt: null,
        name: current?.name ?? row.name ?? null,
        address: current?.address ?? row.address ?? null,
        company: current?.company ?? row.company ?? null,
        country: current?.country ?? row.country ?? null,
        source,
        importBatchId: batch.id,
      },
    });
    restored += 1;
  }

  // 回填真实写入数：skipDuplicates 跳过的不能算成功
  await prisma.importBatch.update({
    where: { id: batch.id },
    data: {
      success: result.count + restored,
      duplicate: Math.max(0, rows.length - result.count - restored),
    },
  });

  return result.count + restored;
}

/** 会话列表：一个人一条，按最后活动时间倒序 */
export interface ConversationRow {
  customerId: number;
  name: string;
  email: string;
  country: string | null;
  stage: CustomerStage;
  snippet: string;
  lastActivity: string;
  unread: number;
  aiNote: string | null;
  aiEnabled: boolean;
  waitingOn: string | null;
  hasReply: boolean;
  lastIsAi: boolean;
  daysSinceSent: number | null;
  threadId: number | null;
}

export type ConversationMode = "ai" | "waiting" | "drafts";

function searchWhere(q?: string): Prisma.CustomerWhereInput {
  const clean = q?.replace(/[%_\\]/g, "").trim();
  if (!clean) return {};
  return {
    OR: [
      { email: { contains: clean, mode: "insensitive" } },
      { name: { contains: clean, mode: "insensitive" } },
      { company: { contains: clean, mode: "insensitive" } },
    ],
  };
}

export async function listConversations(filters: {
  q?: string;
  mode?: ConversationMode;
  stage?: number;
  page?: number;
} = {}): Promise<{
  rows: ConversationRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}> {
  const pageSize = 50;
  const page = Math.max(1, Number.isFinite(filters.page) ? (filters.page as number) : 1);

  const where: Record<string, unknown> = { deletedAt: null, ...searchWhere(filters.q) };

  if (filters.mode === "ai") {
    // 「AI 托管」= 客户来过信，AI 在跟
    where.stage = { in: [STAGE.WAITING, STAGE.PROCESSING] };
    where.messages = { some: { direction: "in" } };
  } else if (filters.mode === "drafts") {
    where.messages = { some: { status: "draft" } };
  } else if (filters.mode === "waiting") {
    // 「已发送·待回」= 发出去还没收到过客户任何来信
    where.stage = STAGE.WAITING;
    where.messages = { none: { direction: "in" } };
  } else if (filters.stage) {
    where.stage = filters.stage;
  }

  const [rows, total] = await Promise.all([
    prisma.customer.findMany({
      where: where as never,
      include: {
        threads: {
          where: { closedAt: null },
          include: {
            messages: {
              where: { status: "sent" },
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        },
        // 有没有收到过客户来信，用来区分「已发送待回」和「AI 托管」
        messages: { where: { direction: "in" }, take: 1, select: { id: true } },
      },
      orderBy: { lastActivityAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.customer.count({ where: where as never }),
  ]);

  const out: ConversationRow[] = rows.map((c) => {
    // 多线程时取"最新有消息的那条"，否则 snippet/aiNote 会显示旧会话
    const threads = [...c.threads].sort((a, b) => {
      const ta = a.messages[0]?.createdAt ?? a.updatedAt;
      const tb = b.messages[0]?.createdAt ?? b.updatedAt;
      return tb.getTime() - ta.getTime();
    });
    const thread = threads[0] ?? null;
    const last = thread?.messages[0] ?? null;
    const lastActivity =
      last?.createdAt ?? thread?.lastInboundAt ?? c.lastActivityAt ?? c.createdAt;
    return {
      customerId: c.id,
      name: c.company?.trim() || c.name || c.email.split("@")[0]!,
      email: c.email,
      country: c.country,
      stage: c.stage as CustomerStage,
      snippet: last?.bodyText?.replace(/\s+/g, " ").slice(0, 60) ?? "还没有消息",
      lastActivity: lastActivity.toISOString(),
      unread: c.threads.reduce((n, t) => n + t.unread, 0),
      aiNote: thread?.aiNote ?? null,
      aiEnabled: thread?.aiEnabled ?? true,
      waitingOn: thread?.waitingOn ?? null,
      hasReply: c.messages.length > 0,
      lastIsAi: last?.isAi ?? false,
      daysSinceSent: c.lastSentAt
        ? Math.floor((Date.now() - c.lastSentAt.getTime()) / 86_400_000)
        : null,
      threadId: thread?.id ?? null,
    };
  });

  // 顺序完全由数据库的 lastActivityAt 决定，这里不再重排（否则跨页会乱）
  return {
    rows: out,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** 会话详情：客户 + 全部往来消息 */
export async function getConversation(customerId: number) {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    include: {
      threads: { where: { closedAt: null } },
    },
  });
  // 软删的客户不再能通过 ?c= 直接打开
  if (!customer || customer.deletedAt) return null;

  const drafts = await prisma.message.findMany({
    where: { customerId, status: "draft" },
    orderBy: { createdAt: "desc" },
    select: { id: true, subject: true, bodyText: true },
  });

  const messages = await prisma.message.findMany({
    where: { customerId, status: "sent" },
    orderBy: { createdAt: "asc" },
    include: {
      attachments: { select: { id: true, filename: true, size: true } },
    },
  });

  // 最近有活动的会话排前面，页面用它取 aiNote
  const threads = [...customer.threads].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  return { customer, threads, messages, drafts };
}

/** 按"谁在处理"分桶，给列表顶部的筛选条用 */
export async function bucketCounts(q?: string) {
  const base: Prisma.CustomerWhereInput = { deletedAt: null, ...searchWhere(q) };
  const [total, human, aiManaged, sentWaiting, blank, won, closed, drafts] = await Promise.all([
    prisma.customer.count({ where: base }),
    prisma.customer.count({ where: { ...base, stage: STAGE.HUMAN } }),
    prisma.customer.count({
      where: {
        ...base,
        stage: { in: [STAGE.WAITING, STAGE.PROCESSING] },
        messages: { some: { direction: "in" } },
      },
    }),
    prisma.customer.count({
      where: { ...base, stage: STAGE.WAITING, messages: { none: { direction: "in" } } },
    }),
    prisma.customer.count({ where: { ...base, stage: STAGE.BLANK } }),
    prisma.customer.count({ where: { ...base, stage: STAGE.WON } }),
    prisma.customer.count({ where: { ...base, stage: STAGE.CLOSED } }),
    prisma.customer.count({ where: { ...base, messages: { some: { status: "draft" } } } }),
  ]);
  return { total, human, aiManaged, sentWaiting, blank, won, closed, drafts };
}

/** 每个阶段的数量，给列表顶部的筛选条用（跟搜索词保持一致） */
export async function stageCounts(q?: string): Promise<Record<number, number>> {
  const where: {
    deletedAt: null;
    OR?: Array<Record<string, { contains: string; mode: "insensitive" }>>;
  } = { deletedAt: null };
  if (q) {
    where.OR = [
      { email: { contains: q, mode: "insensitive" } },
      { name: { contains: q, mode: "insensitive" } },
      { company: { contains: q, mode: "insensitive" } },
    ];
  }

  const grouped = await prisma.customer.groupBy({
    by: ["stage"],
    where,
    _count: { _all: true },
  });
  const out: Record<number, number> = {};
  for (const g of grouped) out[g.stage] = g._count._all;
  return out;
}

/** 通讯录列表：搜索 + 筛选 + 分页 */
export async function listContacts(opts: {
  q?: string;
  stage?: number;
  country?: string;
  page?: number;
  trash?: boolean;
}) {
  const pageSize = 50;
  const page = Math.max(1, Number.isFinite(opts.page) ? (opts.page as number) : 1);
  // LIKE 通配符去掉，否则搜 "%" 会返回全表
  const q = opts.q?.replace(/[%_\\]/g, "").trim();

  const where: Record<string, unknown> = {
    deletedAt: opts.trash ? { not: null } : null,
  };
  if (opts.stage) where.stage = opts.stage;
  if (opts.country) where.country = opts.country;
  if (q) {
    where.AND = q.split(/[\s+＋]+/).filter(Boolean).slice(0,15).map(term => ({
      OR: [
        ...["email","name","company","country","salutation","title","note","website","profile","needs","source"].map(k=>({[k]:{contains:term,mode:"insensitive"}})),
        {grade:{equals:term.toUpperCase().replace(/级$/,"")}},
        {tags:{hasSome:[term,term.toUpperCase(),term.toLowerCase()]}}
      ]
    }));
  }

  const [rows, total] = await Promise.all([
    prisma.customer.findMany({
      where: where as never,
      // Postgres 默认 NULLS FIRST，会把"从未联系"的排到最前面
      orderBy: [{ lastReplyAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        name: true,
        salutation: true,
        title: true,
        website:true, profile:true, needs:true, grade:true, checkedAt:true,
        note: true,
        tags: true,
        email: true,
        company: true,
        country: true,
        stage: true,
        source: true,
        createdAt: true,
        lastSentAt: true,
        lastReplyAt: true,
        deletedAt: true,
      },
    }),
    prisma.customer.count({ where: where as never }),
  ]);

  return {
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name ?? r.email.split("@")[0]!,
      nameRaw: r.name ?? "",
      salutation: r.salutation ?? "",
      title: r.title ?? "",
      website:r.website??"",profile:r.profile??"",needs:r.needs??"",grade:r.grade??"",checkedAt:r.checkedAt?.toISOString()??"",
      note: r.note ?? "",
      tags: r.tags ?? [],
      email: r.email,
      company: r.company ?? "",
      country: r.country ?? "",
      stage: r.stage as CustomerStage,
      source: r.source ?? "",
      lastContact: (r.lastReplyAt ?? r.lastSentAt ?? r.createdAt).toISOString(),
      deleted: r.deletedAt !== null,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export async function countries(): Promise<string[]> {
  const rows = await prisma.customer.groupBy({
    by: ["country"],
    where: { deletedAt: null, country: { not: null } },
    _count: { _all: true },
    orderBy: { _count: { country: "desc" } },
  });
  return rows.map((r) => r.country).filter((c): c is string => Boolean(c));
}

/** 软删 / 恢复 */
export async function softDeleteCustomers(ids: number[]): Promise<number> {
  const res = await prisma.customer.updateMany({
    where: { id: { in: ids }, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  return res.count;
}

export async function restoreCustomers(ids: number[]): Promise<number> {
  const res = await prisma.customer.updateMany({
    where: { id: { in: ids }, deletedAt: { not: null } },
    data: { deletedAt: null },
  });
  return res.count;
}

export async function moveCustomer(
  id: number,
  to: CustomerStage,
  expectedStage?: CustomerStage,
) {
  return transitCustomer(prisma, id, to, {
    expectedStage,
    reason: "manual:board",
    actor: "user",
  });
}
