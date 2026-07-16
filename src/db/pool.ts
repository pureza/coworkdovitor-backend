import pg from "pg";
import { getEnv } from "../config/env.js";

const { Pool, types } = pg;

// DATE (OID 1082): keep the raw 'YYYY-MM-DD' string; the default parser would build a JS Date.
types.setTypeParser(1082, (value: string) => value);
// bigint / int8 (OID 20): cast to Number — safe for our id ranges (see repository-layer.md).
types.setTypeParser(20, (value: string) => Number.parseInt(value, 10));

const env = getEnv();

/**
 * Single shared connection pool. Neon's pooled endpoint already fronts PgBouncer, so a modest
 * `max` is deliberate. `created_at` (timestamptz) is left as a JS Date here and mapped to an ISO
 * string with `.toISOString()` inside the repositories.
 */
export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
});
