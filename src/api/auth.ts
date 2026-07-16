import { createRoute, z } from "@hono/zod-openapi";
import { TooManyRequestsError, UnauthorizedError } from "../errors.js";
import { login, logout } from "../services/auth.js";
import { getClientIp } from "./client-ip.js";
import { createApiApp } from "./openapi.js";
import { FailureRateLimiter } from "./rate-limit.js";
import { UserSchema } from "./schemas.js";

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

// Per-IP and per-email counters, independent: a compound email+IP key would let one IP cycle
// through many emails unthrottled. Tripping either blocks the attempt.
const ipLimiter = new FailureRateLimiter({ maxFailures: MAX_FAILURES, windowMs: WINDOW_MS });
const emailLimiter = new FailureRateLimiter({ maxFailures: MAX_FAILURES, windowMs: WINDOW_MS });

export const authRouter = createApiApp();

const LoginResponseSchema = z.object({ token: z.string(), user: UserSchema });

const loginRoute = createRoute({
  method: "post",
  path: "/auth/login",
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({ email: z.string(), password: z.string() }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: LoginResponseSchema } },
      description: "A signed JWT and the authenticated user",
    },
  },
});

authRouter.openapi(loginRoute, async (c) => {
  const { email, password } = c.req.valid("json");
  const ip = getClientIp(c);
  const emailKey = email.trim().toLowerCase();
  const now = Date.now();

  if (ipLimiter.isLimited(ip, now) || emailLimiter.isLimited(emailKey, now)) {
    throw new TooManyRequestsError("Too many failed login attempts. Please try again later.");
  }

  try {
    const result = await login(email, password);
    ipLimiter.reset(ip);
    emailLimiter.reset(emailKey);
    return c.json(result, 200);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      ipLimiter.recordFailure(ip, now);
      emailLimiter.recordFailure(emailKey, now);
    }
    throw err;
  }
});

const meRoute = createRoute({
  method: "get",
  path: "/auth/me",
  responses: {
    200: {
      content: { "application/json": { schema: UserSchema } },
      description: "The currently authenticated user",
    },
  },
});

authRouter.openapi(meRoute, (c) => {
  return c.json(c.get("user"), 200);
});

const logoutRoute = createRoute({
  method: "post",
  path: "/auth/logout",
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ ok: z.boolean() }) } },
      description: "All of the user’s tokens were revoked",
    },
  },
});

authRouter.openapi(logoutRoute, async (c) => {
  await logout(c.get("user").id);
  return c.json({ ok: true }, 200);
});
