import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 预览和实发必须用同一份签名 */
export async function GET() {
  return NextResponse.json({
    signature: process.env.SMTP_SIGNATURE ?? "Best regards,\nSales Team",
  });
}
