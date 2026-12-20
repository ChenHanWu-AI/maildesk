import { NextResponse } from "next/server";
import { z } from "zod";
import { moveCustomer } from "@/lib/repo";
import { StageConflictError } from "@/lib/transit";
import { handToAi } from "@/lib/ai/handoff";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

const schema = z.object({
  to: z.number().int().min(1).max(6),
  expectedStage: z.number().int().min(1).max(6).optional(),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const customerId = Number(id);
  if (!Number.isInteger(customerId) || customerId <= 0) {
    return NextResponse.json({ error: "客户 id 不合法" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "参数不对" }, { status: 400 });
  }

  try {
    // 选「待人工」= 人工接管：不要求先回一封信，直接把会话交给人工
    if (parsed.data.to === 4) {
      const customer = await prisma.customer.findUnique({ where: { id: customerId } });
      if (!customer) return NextResponse.json({ error: "客户不存在" }, { status: 404 });
      if (customer.stage === 5 || customer.stage === 6) {
        return NextResponse.json({ error: "已成交/已关闭的客户，先改回「AI 托管」再操作" }, { status: 409 });
      }
      if (parsed.data.expectedStage && parsed.data.expectedStage !== customer.stage) {
        return NextResponse.json({ error: "状态已变化，刷新后再试" }, { status: 409 });
      }

      // 事务 + 条件更新：避免和 worker/收信交错覆盖
      await prisma.$transaction(async (tx) => {
        const thread = await tx.thread.findFirst({
          where: { customerId, closedAt: null },
          orderBy: { updatedAt: "desc" },
        });
        if (thread) {
          await tx.thread.update({
            where: { id: thread.id },
            data: { stage: 4, waitingOn: "us", handler: "human", aiEnabled: false, aiDeadlineAt: null, aiAttempts: 0 },
          });
        }
        await tx.customer.updateMany({
          where: { id: customerId, stage: customer.stage },
          data: { stage: 4, lastActivityAt: new Date() },
        });
        if (customer.stage !== 4) {
          await tx.stageHistory.create({
            data: {
              customerId,
              threadId: thread?.id ?? null,
              fromStage: customer.stage,
              toStage: 4,
              reason: "manual:takeover",
              actor: "user",
            },
          });
        }
      });

      return NextResponse.json({ from: customer.stage, to: 4, takeover: true });
    }

    // 选「AI 托管」= 让人工把这条会话交给 AI：有待回复消息就当场试答
    if (parsed.data.to === 2) {
      const result = await handToAi(customerId);
      return NextResponse.json({
        from: null,
        to: result.hit === false ? 4 : 2,
        ai: result,
      });
    }

    const result = await moveCustomer(
      customerId,
      parsed.data.to as 1 | 2 | 3 | 4 | 5 | 6,
      parsed.data.expectedStage as 1 | 2 | 3 | 4 | 5 | 6 | undefined,
    );
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof StageConflictError) {
      const notFound = e.message.includes("不存在");
      return NextResponse.json({ error: e.message }, { status: notFound ? 404 : 409 });
    }
    if (e instanceof Error) {
      return NextResponse.json({ error: e.message }, { status: 409 });
    }
    console.error("[stage] unexpected error", e);
    return NextResponse.json({ error: "服务器内部错误" }, { status: 500 });
  }
}
