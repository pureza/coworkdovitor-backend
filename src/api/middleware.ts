import { createMiddleware } from "hono/factory";
import { UnauthorizedError } from "../errors.js";
import { authenticate } from "../services/auth.js";
import type { AppEnv } from "./types.js";

const BEARER_RE = /^Bearer\s+(\S.*)$/i;

/**
 * Guards `/api/*` (except `POST /api/auth/login`). Reads `Authorization: Bearer <token>`, calls
 * `authenticate`, and stashes the safe `User` on the context. Any failure -> `UnauthorizedError`
 * (-> 401, generic body). Mounted in `app.ts`.
 */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  const match = BEARER_RE.exec((c.req.header("Authorization") ?? "").trim());
  if (!match) throw new UnauthorizedError("Not authenticated");
  const user = await authenticate(match[1]!.trim());
  c.set("user", user);
  await next();
});
