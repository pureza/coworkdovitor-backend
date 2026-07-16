export interface Env {
  NODE_ENV: "development" | "production" | "test";
  DATABASE_URL: string;
  TEST_DATABASE_URL?: string;
  PORT: number;
  CORS_ORIGIN: string[];
  APP_TIMEZONE: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
}

const DEFAULT_PORT = 8787;
const DEFAULT_TIMEZONE = "UTC";
const DEFAULT_JWT_EXPIRES_IN = "12h";
const MIN_JWT_SECRET_LENGTH = 16;
const NODE_ENVS = ["development", "production", "test"] as const;

/** True for a valid IANA time zone (rejects typos so the day-boundary query can't fail later). */
function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Pure environment parser/validator. Reads from an arbitrary source map (not `process.env`
 * directly) so it is trivially unit-testable. Throws with all problems collected at once.
 */
export function parseEnv(src: Record<string, string | undefined>): Env {
  const errors: string[] = [];

  const nodeEnv = (src.NODE_ENV ?? "development").trim() || "development";
  if (!(NODE_ENVS as readonly string[]).includes(nodeEnv)) {
    errors.push(`NODE_ENV must be one of ${NODE_ENVS.join("|")} (got "${nodeEnv}")`);
  }

  const databaseUrl = src.DATABASE_URL?.trim();
  if (!databaseUrl) errors.push("DATABASE_URL is required");

  let port = DEFAULT_PORT;
  const portRaw = src.PORT?.trim();
  if (portRaw) {
    const n = Number(portRaw);
    if (!Number.isInteger(n) || n <= 0 || n > 65535) {
      errors.push(`PORT must be an integer in 1..65535 (got "${portRaw}")`);
    } else {
      port = n;
    }
  }

  const corsOrigin = (src.CORS_ORIGIN ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const appTimezone = (src.APP_TIMEZONE ?? DEFAULT_TIMEZONE).trim() || DEFAULT_TIMEZONE;
  if (!isValidTimeZone(appTimezone)) {
    errors.push(`APP_TIMEZONE must be a valid IANA time zone (got "${appTimezone}")`);
  }

  const jwtSecret = src.JWT_SECRET ?? "";
  if (jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    errors.push(`JWT_SECRET is required and must be at least ${MIN_JWT_SECRET_LENGTH} characters`);
  }

  const jwtExpiresIn = src.JWT_EXPIRES_IN?.trim() || DEFAULT_JWT_EXPIRES_IN;
  const testDatabaseUrl = src.TEST_DATABASE_URL?.trim() || undefined;

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n- ${errors.join("\n- ")}`);
  }

  return {
    NODE_ENV: nodeEnv as Env["NODE_ENV"],
    DATABASE_URL: databaseUrl as string,
    TEST_DATABASE_URL: testDatabaseUrl,
    PORT: port,
    CORS_ORIGIN: corsOrigin,
    APP_TIMEZONE: appTimezone,
    JWT_SECRET: jwtSecret,
    JWT_EXPIRES_IN: jwtExpiresIn,
  };
}

let cached: Env | undefined;

/** Memoised, validated env singleton parsed from `process.env`. */
export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
