import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";

/** A migration read off disk, with its content hash. */
export interface MigrationFile {
  name: string;
  sql: string;
  checksum: string;
}

/** A row of `schema_migrations`: a migration already recorded as applied. */
export interface AppliedMigration {
  name: string;
  checksum: string;
}

/** A migration whose file no longer matches the checksum recorded when it was applied. */
export interface MigrationDrift {
  name: string;
  expected: string;
  actual: string;
}

export interface MigrationPlan {
  toApply: MigrationFile[];
  drift: MigrationDrift[];
}

/** Minimal shape of the `pg` client `runMigrations` needs — keeps the runner unit-testable. */
export interface MigrationClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: AppliedMigration[] }>;
}

// Arbitrary but fixed key: two instances booting during a rolling deploy serialise on this lock.
const ADVISORY_LOCK_KEY = 8163264;

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "migrations");

const CREATE_SCHEMA_MIGRATIONS_SQL = `
  CREATE TABLE IF NOT EXISTS schema_migrations (
    name       text PRIMARY KEY,
    checksum   text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )
`;

export function sha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/** `.sql` files in ascending filename order — the order migrations are applied. */
export function sortMigrationNames(names: string[]): string[] {
  return names.filter((n) => n.endsWith(".sql")).sort((a, b) => a.localeCompare(b));
}

/**
 * Decide, without touching the database, which migrations still need applying and which recorded
 * ones have drifted (file edited after being applied). Preserves the order of `available`.
 */
export function planMigrations(available: MigrationFile[], applied: AppliedMigration[]): MigrationPlan {
  const appliedByName = new Map(applied.map((a) => [a.name, a.checksum]));
  const toApply: MigrationFile[] = [];
  const drift: MigrationDrift[] = [];

  for (const file of available) {
    const recorded = appliedByName.get(file.name);
    if (recorded === undefined) {
      toApply.push(file);
    } else if (recorded !== file.checksum) {
      drift.push({ name: file.name, expected: recorded, actual: file.checksum });
    }
  }

  return { toApply, drift };
}

export async function loadMigrationFiles(dir: string): Promise<MigrationFile[]> {
  const names = sortMigrationNames(await readdir(dir));
  const files: MigrationFile[] = [];
  for (const name of names) {
    const sql = await readFile(join(dir, name), "utf8");
    files.push({ name, sql, checksum: sha256(sql) });
  }
  return files;
}

function driftMessage(drift: MigrationDrift[]): string {
  const lines = drift.map((d) => `  - ${d.name}: recorded ${d.expected}, file now ${d.actual}`);
  return `Migration drift detected (a migration was edited after being applied):\n${lines.join("\n")}`;
}

/**
 * Ensure `schema_migrations` exists, then apply every pending migration in order, each inside its
 * own transaction (rolls back on error). Throws before applying anything if drift is detected.
 * Returns the names of the migrations actually applied. Assumes the caller holds the advisory lock.
 */
export async function runMigrations(client: MigrationClient, available: MigrationFile[]): Promise<string[]> {
  await client.query(CREATE_SCHEMA_MIGRATIONS_SQL);
  const { rows: applied } = await client.query("SELECT name, checksum FROM schema_migrations");
  const plan = planMigrations(available, applied);

  if (plan.drift.length > 0) {
    throw new Error(driftMessage(plan.drift));
  }

  const appliedNames: string[] = [];
  for (const migration of plan.toApply) {
    await client.query("BEGIN");
    try {
      await client.query(migration.sql);
      await client.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [
        migration.name,
        migration.checksum,
      ]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
    appliedNames.push(migration.name);
  }

  return appliedNames;
}

export async function migrate(pool: Pool, dir: string = MIGRATIONS_DIR): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [ADVISORY_LOCK_KEY]);
    const available = await loadMigrationFiles(dir);
    return await runMigrations(client as unknown as MigrationClient, available);
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [ADVISORY_LOCK_KEY]).catch(() => {});
    client.release();
  }
}

async function main(): Promise<void> {
  await import("dotenv/config");
  const { pool } = await import("../src/db/pool.js");
  try {
    const applied = await migrate(pool);
    if (applied.length === 0) {
      console.log("Schema up to date; no migrations to apply.");
    } else {
      console.log(`Applied ${applied.length} migration(s):`);
      for (const name of applied) console.log(`  - ${name}`);
    }
  } finally {
    await pool.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
