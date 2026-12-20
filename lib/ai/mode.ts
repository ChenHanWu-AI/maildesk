import { prisma } from "../db.ts";

export type AiMode = "auto" | "draft";

const KEY = "ai:mode";

/** auto=直接回；draft=只生成草稿，等人点发送 */
export async function getAiMode(): Promise<AiMode> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  const mode = (row?.value as { mode?: string } | undefined)?.mode;
  return mode === "auto" ? "auto" : "draft";
}

export async function setAiMode(mode: AiMode): Promise<void> {
  await prisma.setting.upsert({
    where: { key: KEY },
    update: { value: { mode } },
    create: { key: KEY, value: { mode } },
  });
}
