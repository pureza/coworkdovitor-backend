import { pool } from "../db/pool.js";
import type { User, UserAuthRecord } from "../models/user.js";

interface UserAuthRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  token_version: number;
  disabled: boolean;
  created_at: Date;
}

interface UserRow {
  id: number;
  name: string;
  email: string;
  created_at: Date;
}

const AUTH_COLUMNS = "id, name, email, password_hash, token_version, disabled, created_at";

function toAuthRecord(row: UserAuthRow): UserAuthRecord {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    passwordHash: row.password_hash,
    tokenVersion: row.token_version,
    disabled: row.disabled,
    createdAt: row.created_at.toISOString(),
  };
}

function toUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    createdAt: row.created_at.toISOString(),
  };
}

/** Full auth record (incl. `passwordHash`) — for `services/auth` login only. `null` if none. */
export async function findUserByEmail(email: string): Promise<UserAuthRecord | null> {
  const { rows } = await pool.query<UserAuthRow>(`SELECT ${AUTH_COLUMNS} FROM users WHERE email = $1`, [email]);
  const row = rows[0];
  return row ? toAuthRecord(row) : null;
}

/** Full auth record by id — used by `requireAuth` (ver + disabled check) and `GET /api/auth/me`. */
export async function findUserById(id: number): Promise<UserAuthRecord | null> {
  const { rows } = await pool.query<UserAuthRow>(`SELECT ${AUTH_COLUMNS} FROM users WHERE id = $1`, [id]);
  const row = rows[0];
  return row ? toAuthRecord(row) : null;
}

/** Insert an already-hashed user. Returns the safe `User` (no `password_hash`). 23505 -> taken. */
export async function insertUser(input: { name: string; email: string; passwordHash: string }): Promise<User> {
  const { rows } = await pool.query<UserRow>(
    `INSERT INTO users (name, email, password_hash)
     VALUES ($1, $2, $3)
     RETURNING id, name, email, created_at`,
    [input.name, input.email, input.passwordHash],
  );
  return toUser(rows[0]!);
}

/** Revoke every outstanding JWT for the user (logout / revoke-all). */
export async function bumpTokenVersion(id: number): Promise<boolean> {
  const { rowCount } = await pool.query("UPDATE users SET token_version = token_version + 1 WHERE id = $1", [id]);
  return (rowCount ?? 0) > 0;
}

/** Change the password and revoke old tokens in the same statement. */
export async function updateUserPassword(id: number, passwordHash: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    "UPDATE users SET password_hash = $2, token_version = token_version + 1 WHERE id = $1",
    [id, passwordHash],
  );
  return (rowCount ?? 0) > 0;
}

/** Toggle the disabled flag; disabling also revokes outstanding tokens (atomically). */
export async function setUserDisabled(id: number, disabled: boolean): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE users
     SET disabled = $2,
         token_version = token_version + CASE WHEN $2 THEN 1 ELSE 0 END
     WHERE id = $1`,
    [id, disabled],
  );
  return (rowCount ?? 0) > 0;
}
