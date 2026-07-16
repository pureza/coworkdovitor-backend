import { SignJWT, jwtVerify } from "jose";
import { getEnv } from "../config/env.js";

const ALG = "HS256";

/** The signed token payload. This is an auth-transport shape, not a domain model. */
export interface JwtClaims {
  sub: number;
  email: string;
  ver: number;
  iat: number;
  exp: number;
}

function secret(): Uint8Array {
  return new TextEncoder().encode(getEnv().JWT_SECRET);
}

export async function signJwt(input: { sub: number; email: string; ver: number }): Promise<string> {
  return new SignJWT({ email: input.email, ver: input.ver })
    .setProtectedHeader({ alg: ALG })
    .setSubject(String(input.sub))
    .setIssuedAt()
    .setExpirationTime(getEnv().JWT_EXPIRES_IN)
    .sign(secret());
}

/**
 * Verify a token and return its claims. Pins the algorithm to HS256 so a token with a swapped
 * (or `none`) alg is rejected — no algorithm-confusion. Throws on bad signature, expiry, wrong
 * alg, or malformed/incomplete claims.
 */
export async function verifyJwt(token: string): Promise<JwtClaims> {
  const { payload } = await jwtVerify(token, secret(), { algorithms: [ALG] });
  const sub = Number(payload.sub);
  const { ver, email, iat, exp } = payload;
  if (
    !Number.isInteger(sub) ||
    typeof ver !== "number" ||
    typeof email !== "string" ||
    typeof iat !== "number" ||
    typeof exp !== "number"
  ) {
    throw new Error("Invalid token claims");
  }
  return { sub, email, ver, iat, exp };
}
