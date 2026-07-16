import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";

/**
 * The client IP: the leftmost `X-Forwarded-For` entry (Render's proxy sets it), else the socket
 * address. Falls back to `'unknown'` if neither is available — e.g. an in-process `app.request`
 * has no socket, and `getConnInfo` throws there. The rate limiter must degrade, never 500 login.
 */
export function getClientIp(c: Context): string {
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}
