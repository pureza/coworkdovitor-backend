import type { User } from "../models/user.js";

/** Hono environment shared across the API: `requireAuth` stashes the authenticated user here. */
export interface AppEnv {
  Variables: {
    user: User;
  };
}
