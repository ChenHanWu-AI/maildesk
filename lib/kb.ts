import { prisma } from "./db.ts";

const KEY = "kb:document";

export const DEFAULT_KB = "";

export async function getKb(): Promise<string> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  const v = row?.value as { text?: string } | undefined;
  if (!v?.text) {
    return DEFAULT_KB;
  }
  return v.text;
}

export async function saveKb(text: string): Promise<void> {
  await prisma.setting.upsert({
    where: { key: KEY },
    update: { value: { text } },
    create: { key: KEY, value: { text } },
  });
}
