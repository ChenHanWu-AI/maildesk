import { NextResponse } from "next/server";
import { getSignature } from "@/lib/app-config";
import { smtpConfigured } from "@/lib/mail/send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 预览和实发必须用同一份签名 */
export async function GET() {
  return NextResponse.json({
    signature: getSignature(),
    canSend: smtpConfigured(),
  });
}
