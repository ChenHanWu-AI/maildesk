import { NextResponse } from "next/server";
import { stats } from "@/lib/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    time: new Date().toISOString(),
    store: "postgres",
    stats: await stats(),
  });
}
