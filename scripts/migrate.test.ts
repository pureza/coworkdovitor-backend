import { describe, expect, it } from "vitest";
import {
  planMigrations,
  runMigrations,
  sha256,
  sortMigrationNames,
  type AppliedMigration,
  type MigrationClient,
  type MigrationFile,
} from "./migrate.js";

function file(name: string, sql: string): MigrationFile {
  return { name, sql, checksum: sha256(sql) };
}

describe("sha256", () => {
  it("should be stable and content-sensitive", () => {
    expect(sha256("abc")).toBe(sha256("abc"));
    expect(sha256("abc")).not.toBe(sha256("abc "));
  });
});

describe("sortMigrationNames", () => {
  it("should keep only .sql files, sorted ascending", () => {
    const input = ["003_users.sql", "README.md", "001_init.sql", "002_desks.sql"];
    expect(sortMigrationNames(input)).toEqual(["001_init.sql", "002_desks.sql", "003_users.sql"]);
  });
});

describe("planMigrations", () => {
  it("should apply all when nothing is recorded, preserving order", () => {
    const available = [file("001_init.sql", "a"), file("002_desks.sql", "b")];
    const plan = planMigrations(available, []);
    expect(plan.drift).toEqual([]);
    expect(plan.toApply.map((m) => m.name)).toEqual(["001_init.sql", "002_desks.sql"]);
  });

  it("should skip already-applied migrations with matching checksums", () => {
    const first = file("001_init.sql", "a");
    const available = [first, file("002_desks.sql", "b")];
    const applied: AppliedMigration[] = [{ name: first.name, checksum: first.checksum }];
    const plan = planMigrations(available, applied);
    expect(plan.drift).toEqual([]);
    expect(plan.toApply.map((m) => m.name)).toEqual(["002_desks.sql"]);
  });

  it("should flag drift when a recorded migration file has changed", () => {
    const available = [file("001_init.sql", "edited")];
    const applied: AppliedMigration[] = [{ name: "001_init.sql", checksum: sha256("original") }];
    const plan = planMigrations(available, applied);
    expect(plan.toApply).toEqual([]);
    expect(plan.drift).toEqual([{ name: "001_init.sql", expected: sha256("original"), actual: sha256("edited") }]);
  });
});

class FakeClient implements MigrationClient {
  readonly queries: { sql: string; params?: unknown[] }[] = [];
  private failOn?: string;

  constructor(
    private readonly applied: AppliedMigration[] = [],
    opts: { failOn?: string } = {},
  ) {
    this.failOn = opts.failOn;
  }

  async query(sql: string, params?: unknown[]): Promise<{ rows: AppliedMigration[] }> {
    this.queries.push({ sql, params });
    if (this.failOn !== undefined && sql.includes(this.failOn)) {
      throw new Error(`boom: ${this.failOn}`);
    }
    if (sql.startsWith("SELECT name, checksum")) {
      return { rows: this.applied };
    }
    return { rows: [] };
  }

  sqls(): string[] {
    return this.queries.map((q) => q.sql.trim());
  }
}

describe("runMigrations", () => {
  it("should create the tracking table then apply pending migrations, each committed", async () => {
    const client = new FakeClient();
    const available = [file("001_init.sql", "CREATE A"), file("002_desks.sql", "CREATE B")];

    const applied = await runMigrations(client, available);

    expect(applied).toEqual(["001_init.sql", "002_desks.sql"]);
    const sqls = client.sqls();
    expect(sqls[0]).toContain("CREATE TABLE IF NOT EXISTS schema_migrations");
    expect(sqls).toContain("CREATE A");
    expect(sqls).toContain("CREATE B");
    expect(sqls.filter((s) => s === "BEGIN")).toHaveLength(2);
    expect(sqls.filter((s) => s === "COMMIT")).toHaveLength(2);
    expect(sqls).not.toContain("ROLLBACK");

    const inserts = client.queries.filter((q) => q.sql.startsWith("INSERT INTO schema_migrations"));
    expect(inserts.map((q) => q.params?.[0])).toEqual(["001_init.sql", "002_desks.sql"]);
  });

  it("should skip migrations already recorded", async () => {
    const first = file("001_init.sql", "CREATE A");
    const client = new FakeClient([{ name: first.name, checksum: first.checksum }]);
    const available = [first, file("002_desks.sql", "CREATE B")];

    const applied = await runMigrations(client, available);

    expect(applied).toEqual(["002_desks.sql"]);
    expect(client.sqls()).not.toContain("CREATE A");
  });

  it("should throw on drift without applying anything", async () => {
    const client = new FakeClient([{ name: "001_init.sql", checksum: sha256("original") }]);
    const available = [file("001_init.sql", "CREATE EDITED")];

    await expect(runMigrations(client, available)).rejects.toThrow(/drift/i);
    expect(client.sqls()).not.toContain("BEGIN");
  });

  it("should roll back and rethrow when applying a migration fails", async () => {
    const client = new FakeClient([], { failOn: "CREATE A" });
    const available = [file("001_init.sql", "CREATE A")];

    await expect(runMigrations(client, available)).rejects.toThrow(/boom/);
    expect(client.sqls()).toContain("ROLLBACK");
    expect(client.sqls()).not.toContain("COMMIT");
  });
});
