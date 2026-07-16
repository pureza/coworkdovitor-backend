import { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { api } from "./api/index.js";
import { requireAuth } from "./api/middleware.js";
import type { AppEnv } from "./api/types.js";
import { getEnv } from "./config/env.js";
import { pool } from "./db/pool.js";
import { AppError } from "./errors.js";

const MAX_BODY_BYTES = 100 * 1024;

export function createApp(): OpenAPIHono<AppEnv> {
  const env = getEnv();
  const app = new OpenAPIHono<AppEnv>();

  app.use("*", logger());
  app.use("*", bodyLimit({ maxSize: MAX_BODY_BYTES }));
  app.use(
    "/api/*",
    cors({
      origin: env.CORS_ORIGIN,
      allowHeaders: ["Content-Type", "Authorization"],
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    }),
  );

  // Guard all /api/* routes except the login endpoint (and CORS preflight).
  app.use("/api/*", async (c, next) => {
    if (c.req.method === "OPTIONS") return next();
    if (c.req.method === "POST" && c.req.path === "/api/auth/login") return next();
    return requireAuth(c, next);
  });

  app.get("/health", async (c) => {
    await pool.query("SELECT 1");
    return c.json({ status: "ok" });
  });

  app.route("/api", api);

  // OpenAPI document, dev-only. The SPA's typed client is generated from this at build time; it
  // is disabled in production (the route is simply never registered → 404).
  if (env.NODE_ENV !== "production") {
    app.doc("/doc", {
      openapi: "3.0.0",
      info: { title: "Cowork Desk Manager API", version: "0.1.0" },
    });
  }

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: err.message }, err.status as ContentfulStatusCode);
    }
    console.error(err);
    return c.json({ error: "Internal error" }, 500);
  });

  return app;
}
