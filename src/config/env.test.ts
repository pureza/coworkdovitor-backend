import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.js";

const valid: Record<string, string> = {
  DATABASE_URL: "postgresql://u:p@host/db?sslmode=require",
  JWT_SECRET: "a".repeat(32),
};

describe("parseEnv", () => {
  it("should parse a minimal valid env with defaults", () => {
    const env = parseEnv(valid);
    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(8787);
    expect(env.APP_TIMEZONE).toBe("UTC");
    expect(env.JWT_EXPIRES_IN).toBe("12h");
    expect(env.CORS_ORIGIN).toEqual([]);
    expect(env.TEST_DATABASE_URL).toBeUndefined();
  });

  it("should require DATABASE_URL", () => {
    expect(() => parseEnv({ JWT_SECRET: "a".repeat(32) })).toThrow(/DATABASE_URL is required/);
  });

  it("should require a JWT_SECRET of at least 16 chars", () => {
    expect(() => parseEnv({ ...valid, JWT_SECRET: "short" })).toThrow(/JWT_SECRET/);
  });

  it("should parse and validate PORT", () => {
    expect(parseEnv({ ...valid, PORT: "3000" }).PORT).toBe(3000);
    expect(() => parseEnv({ ...valid, PORT: "0" })).toThrow(/PORT/);
    expect(() => parseEnv({ ...valid, PORT: "abc" })).toThrow(/PORT/);
    expect(() => parseEnv({ ...valid, PORT: "99999" })).toThrow(/PORT/);
  });

  it("should split, trim and de-blank CORS_ORIGIN", () => {
    expect(parseEnv({ ...valid, CORS_ORIGIN: "http://a.com, http://b.com ," }).CORS_ORIGIN).toEqual([
      "http://a.com",
      "http://b.com",
    ]);
  });

  it("should accept a valid IANA APP_TIMEZONE and reject a bad one", () => {
    expect(parseEnv({ ...valid, APP_TIMEZONE: "Europe/Lisbon" }).APP_TIMEZONE).toBe("Europe/Lisbon");
    expect(() => parseEnv({ ...valid, APP_TIMEZONE: "Mars/Phobos" })).toThrow(/APP_TIMEZONE/);
  });

  it("should reject an invalid NODE_ENV", () => {
    expect(() => parseEnv({ ...valid, NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
  });

  it("should carry optional TEST_DATABASE_URL through", () => {
    expect(parseEnv({ ...valid, TEST_DATABASE_URL: "postgresql://x/y" }).TEST_DATABASE_URL).toBe("postgresql://x/y");
  });

  it("should collect multiple problems into one error", () => {
    try {
      parseEnv({ PORT: "x" });
      expect.unreachable();
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).toMatch(/DATABASE_URL/);
      expect(msg).toMatch(/JWT_SECRET/);
      expect(msg).toMatch(/PORT/);
    }
  });
});
