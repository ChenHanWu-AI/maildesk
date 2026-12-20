import type { NextRequest } from "next/server";

/**
 * 本地单用户应用的最低防线：
 * 只接受 Host 为 localhost/127.0.0.1 的请求，且拒绝跨站 Origin。
 * 不能替代登录，但能挡住"用户浏览器里别的网页偷偷 POST 本机 3100"。
 */
export function isLocalRequest(req: Request | NextRequest): boolean {
  const host = (req.headers.get("host") ?? "").split(":")[0].toLowerCase();
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) return false;

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const u = new URL(origin);
      if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(u.hostname.toLowerCase())) {
        return false;
      }
    } catch {
      return false;
    }
  }

  if ((req.headers.get("sec-fetch-site") ?? "").toLowerCase() === "cross-site") return false;
  return true;
}
