import { SignJWT } from "jose";
import { describe, expect, it, vi } from "vitest";

const SECRET = "test-secret-at-least-16-chars-long";
vi.mock("../config/env.js", () => ({
  getEnv: () => ({ JWT_SECRET: SECRET, JWT_EXPIRES_IN: "12h" }),
}));

const { signJwt, verifyJwt } = await import("./jwt.js");

const key = new TextEncoder().encode(SECRET);

describe("signJwt / verifyJwt", () => {
  it("should round-trip the claims", async () => {
    const token = await signJwt({ sub: 42, email: "a@b.com", ver: 3 });
    const claims = await verifyJwt(token);
    expect(claims.sub).toBe(42);
    expect(claims.email).toBe("a@b.com");
    expect(claims.ver).toBe(3);
    expect(typeof claims.iat).toBe("number");
    expect(typeof claims.exp).toBe("number");
  });

  it("should reject a token signed with a different secret", async () => {
    const forged = await new SignJWT({ email: "a@b.com", ver: 1 })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("42")
      .setIssuedAt()
      .setExpirationTime("12h")
      .sign(new TextEncoder().encode("a-totally-different-secret-value"));
    await expect(verifyJwt(forged)).rejects.toThrow();
  });

  it("should reject an expired token", async () => {
    const expired = await new SignJWT({ email: "a@b.com", ver: 1 })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("42")
      .setIssuedAt(0)
      .setExpirationTime(0)
      .sign(key);
    await expect(verifyJwt(expired)).rejects.toThrow();
  });

  it("should reject a token whose alg is not HS256 (no algorithm confusion)", async () => {
    const wrongAlg = await new SignJWT({ email: "a@b.com", ver: 1 })
      .setProtectedHeader({ alg: "HS512" })
      .setSubject("42")
      .setIssuedAt()
      .setExpirationTime("12h")
      .sign(key);
    await expect(verifyJwt(wrongAlg)).rejects.toThrow();
  });
});
