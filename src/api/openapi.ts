import { OpenAPIHono } from "@hono/zod-openapi";
import { ValidationError } from "../errors.js";
import type { AppEnv } from "./types.js";

/**
 * An `OpenAPIHono` typed with {@link AppEnv} whose request-shape validation failures become a
 * {@link ValidationError}, so the central `onError` renders them as `{ error }` with `400` — the
 * same envelope as every other error. Every router in `api/` is built with this.
 */
export function createApiApp(): OpenAPIHono<AppEnv> {
  return new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (!result.success) {
        throw new ValidationError("Invalid request");
      }
    },
  });
}
