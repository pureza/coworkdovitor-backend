import { signJwt, verifyJwt } from "../auth/jwt.js";
import { verifyPassword } from "../auth/password.js";
import { UnauthorizedError, ValidationError } from "../errors.js";
import type { User, UserAuthRecord } from "../models/user.js";
import { bumpTokenVersion, findUserByEmail, findUserById } from "../repositories/users.js";
import { isEmail } from "../validation.js";

// A fixed valid Argon2id hash. When no user matches, login still runs verifyPassword against
// this so the no-user and wrong-password paths take ~equal time (no email enumeration by latency).
const DUMMY_HASH = "$argon2id$v=19$m=19456,t=2,p=1$ZdVLdbv4aleyK8/WTcOHoQ$8q6OoZMM30BUG3sJy4XlqihN7ZsbaNmgMj7ZmlnJb+0";

function toSafeUser(record: UserAuthRecord): User {
  return {
    id: record.id,
    name: record.name,
    email: record.email,
    createdAt: record.createdAt,
  };
}

export async function login(email: string, password: string): Promise<{ token: string; user: User }> {
  if (!isEmail(email)) throw new ValidationError("A valid email is required");
  if (password.length === 0) throw new ValidationError("Password is required");

  const record = await findUserByEmail(email.toLowerCase());
  const passwordOk = await verifyPassword(record?.passwordHash ?? DUMMY_HASH, password);

  // One generic error for a missing user, wrong password, or disabled account: no enumeration.
  if (!record || record.disabled || !passwordOk) {
    throw new UnauthorizedError("Invalid credentials");
  }

  const token = await signJwt({ sub: record.id, email: record.email, ver: record.tokenVersion });
  return { token, user: toSafeUser(record) };
}

export async function authenticate(token: string): Promise<User> {
  let claims;
  try {
    claims = await verifyJwt(token);
  } catch {
    throw new UnauthorizedError("Not authenticated");
  }

  const record = await findUserById(claims.sub);
  if (!record || record.disabled || claims.ver !== record.tokenVersion) {
    throw new UnauthorizedError("Not authenticated");
  }
  return toSafeUser(record);
}

export async function logout(userId: number): Promise<void> {
  await bumpTokenVersion(userId);
}
