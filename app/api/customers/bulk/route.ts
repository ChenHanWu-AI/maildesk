import { NextResponse } from "next/server";
import { z } from "zod";
import { softDeleteCustomers, restoreCustomers } from "@/lib/repo";

export const runtime = "nodejs";

const schema = z.object({
  action: z.enum(["delete", "restore"]),
  ids: z.array(z.number().int().positive()).min(1).max(200),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "参数不对" }, { status: 400 });
  }

  const { action, ids } = parsed.data;
  const affected =
    action === "delete" ? await softDeleteCustomers(ids) : await restoreCustomers(ids);

  return NextResponse.json({ affected });
}
