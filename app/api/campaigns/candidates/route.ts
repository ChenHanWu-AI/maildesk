import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { STAGE } from "@/lib/stage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 群发候选人：默认只给「空白」，并排除退订/黑名单 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const stage = Number(url.searchParams.get("stage") ?? String(STAGE.BLANK));
  const q = url.searchParams.get("q")?.trim() ?? "";
  const country = url.searchParams.get("country")?.trim() ?? "";
  // 只看至少 N 天没回的（默认 0 = 不过滤）
  const minDaysParam = url.searchParams.get("minDays");
  // 跟进默认至少 7 天：避免"不限天数"把刚聊过的客户当成没回
  const minDays = Math.max(0, Number(minDaysParam ?? (stage === STAGE.WAITING ? 7 : 0)) || 0);

  const suppressed = await prisma.suppression.findMany({ select: { email: true } });
  const suppressedSet = new Set(suppressed.map((s) => s.email));

  const where: {
    deletedAt: null;
    stage: number;
    country?: string;
    OR?: Array<Record<string, { contains: string; mode: "insensitive" }>>;
  } = { deletedAt: null, stage };

  if (country) {
    where.country = { equals: country, mode: "insensitive" } as never;
  }

  if (q) {
    where.OR = [
      { email: { contains: q, mode: "insensitive" } },
      { name: { contains: q, mode: "insensitive" } },
      { company: { contains: q, mode: "insensitive" } },
      { salutation: { contains: q, mode: "insensitive" } },
      { title: { contains: q, mode: "insensitive" } },
      { country: { contains: q, mode: "insensitive" } },
    ];
  }

  // 当前筛选条件下的国家列表（和候选集保持同一口径）
  const countryRows = await prisma.customer.findMany({
    where: { ...where, NOT: { country: null } } as never,
    distinct: ["country"],
    select: { country: true },
    orderBy: { country: "asc" },
  });
  const countries = countryRows.map((r) => r.country).filter(Boolean);

  if (q) {
    where.OR = [
      { email: { contains: q, mode: "insensitive" } },
      { name: { contains: q, mode: "insensitive" } },
      { company: { contains: q, mode: "insensitive" } },
    ];
  }

  const rows = await prisma.customer.findMany({
    where,
    orderBy: stage === STAGE.WAITING ? { lastSentAt: "asc" } : { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      email: true,
      country: true,
      company: true,
      salutation: true,
      title: true,
      stage: true,
      lastSentAt: true,
    },
  });

  // 「已发送·待回」只保留真的没回的：最后一条来信必须早于最后一次发信
  let repliedFiltered = 0;
  let tooRecent = 0;
  const candidates = [];
  for (const r of rows) {
    if (suppressedSet.has(r.email)) continue;

    let lastOutAt = r.lastSentAt;
    if (stage === STAGE.WAITING) {
      // 以"最后一条外发"为界：客户之后没再说话，才叫"等他回"
      // （聊过又沉默的客户也要能进跟进名单，否则永远发不了第二批）
      const lastOut = await prisma.message.findFirst({
        where: { customerId: r.id, direction: "out", status: "sent" },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      lastOutAt = lastOut?.createdAt ?? r.lastSentAt;

      const replied = await prisma.message.findFirst({
        where: {
          customerId: r.id,
          direction: "in",
          ...(lastOutAt ? { createdAt: { gt: lastOutAt } } : {}),
        },
        select: { id: true },
      });
      if (replied) {
        repliedFiltered += 1;
        continue;
      }
    }

    const days = lastOutAt
      ? Math.floor((Date.now() - lastOutAt.getTime()) / 86_400_000)
      : null;

    // 聊过又沉默的人：标出来，发的时候用跟进话术而不是首封模板
    const anyInbound = await prisma.message.findFirst({
      where: { customerId: r.id, direction: "in" },
      select: { id: true },
    });

    // 只发「至少 N 天没回」的人
    if (stage === STAGE.WAITING && minDays > 0) {
      if (days === null || days < minDays) {
        tooRecent += 1;
        continue;
      }
    }

    candidates.push({
      id: r.id,
      name: r.name ?? r.email.split("@")[0],
      email: r.email,
      country: r.country,
      company: r.company,
      salutation: r.salutation,
      title: r.title,
      stage: r.stage,
      lastSentAt: lastOutAt,
      daysSinceSent: days,
      everReplied: Boolean(anyInbound),
    });
  }

  return NextResponse.json({
    candidates,
    countries,
    total: candidates.length,
    filteredSuppressed: rows.length - candidates.length - repliedFiltered - tooRecent,
    filteredReplied: repliedFiltered,
    filteredTooRecent: tooRecent,
  });
}
