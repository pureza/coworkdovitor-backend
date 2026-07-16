import { hash, verify } from "@node-rs/argon2";

// @node-rs/argon2 defaults to Argon2id with OWASP-recommended params — no options needed.
// (Algorithm is an ambient const enum and can't be referenced under verbatimModuleSyntax.)

/** Hash a plaintext password with Argon2id (recommended params). The only place hashing happens. */
export function hashPassword(plain: string): Promise<string> {
  return hash(plain);
}

/** Verify a plaintext password against an Argon2 hash. A malformed hash verifies as `false`. */
export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    return await verify(hashed, plain);
  } catch {
    return false;
  }
}
