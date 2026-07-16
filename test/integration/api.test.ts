import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const hasTestDb = Boolean(process.env.TEST_DATABASE_URL);

type App = ReturnType<(typeof import("../../src/app.js"))["createApp"]>;
type PoolType = (typeof import("../../src/db/pool.js"))["pool"];
type CreateUser = (typeof import("../../src/services/users.js"))["createUser"];
type SetDisabled = (typeof import("../../src/services/users.js"))["setDisabled"];

const STAFF = { name: "Operator", email: "op@example.com", password: "integration-pass-1234" };

describe.skipIf(!hasTestDb)("integration (real Postgres)", () => {
  let pool: PoolType;
  let app: App;
  let createUser: CreateUser;
  let setDisabled: SetDisabled;

  async function jsonRequest(path: string, method: string, body: unknown, token?: string): Promise<Response> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    return app.request(path, { method, headers, body: JSON.stringify(body) });
  }

  async function get(path: string, token: string): Promise<Response> {
    return app.request(path, { headers: { Authorization: `Bearer ${token}` } });
  }

  async function login(password = STAFF.password): Promise<Response> {
    return jsonRequest("/api/auth/login", "POST", { email: STAFF.email, password });
  }

  async function tokenFor(): Promise<string> {
    const res = await login();
    const body = (await res.json()) as { token: string };
    return body.token;
  }

  async function createCustomer(token: string, email: string): Promise<number> {
    const res = await jsonRequest("/api/customers", "POST", { name: "Cust", email }, token);
    const body = (await res.json()) as { id: number };
    return body.id;
  }

  beforeAll(async () => {
    ({ pool } = await import("../../src/db/pool.js"));
    const { migrate } = await import("../../scripts/migrate.js");
    await migrate(pool);
    const { createApp } = await import("../../src/app.js");
    app = createApp();
    ({ createUser, setDisabled } = await import("../../src/services/users.js"));
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE reservations, reservation_customers, customers, users RESTART IDENTITY CASCADE");
    await createUser(STAFF);
  });

  describe("auth", () => {
    it("should reject an unauthenticated request to a protected route", async () => {
      const res = await app.request("/api/desks");
      expect(res.status).toBe(401);
    });

    it("should reject a wrong password and accept the right one", async () => {
      expect((await login("wrong-password-xx")).status).toBe(401);
      const ok = await login();
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { token: string; user: { email: string } };
      expect(body.token).toBeTruthy();
      expect(body.user.email).toBe(STAFF.email);
      expect(body.user).not.toHaveProperty("passwordHash");
    });

    it("should return the user for a valid token, then 401 after logout revokes it", async () => {
      const token = await tokenFor();
      expect((await get("/api/auth/me", token)).status).toBe(200);
      expect((await jsonRequest("/api/auth/logout", "POST", {}, token)).status).toBe(200);
      expect((await get("/api/auth/me", token)).status).toBe(401);
    });

    it("should reject a disabled user at login", async () => {
      await setDisabled(1, true);
      expect((await login()).status).toBe(401);
    });
  });

  describe("board (json_agg nesting)", () => {
    it("should nest customers on an occupied desk and return [] for free desks", async () => {
      const token = await tokenFor();
      const customerId = await createCustomer(token, "ada@example.com");
      const created = await jsonRequest(
        "/api/reservations",
        "POST",
        { deskNumber: 1, start: "2000-01-01", end: null, customerIds: [customerId] },
        token,
      );
      expect(created.status).toBe(201);

      const board = (await get("/api/desks", token).then((r) => r.json())) as {
        desks: { number: number; reservations: { customers: { id: number }[] }[] }[];
      };
      const desk1 = board.desks.find((d) => d.number === 1)!;
      const desk2 = board.desks.find((d) => d.number === 2)!;
      expect(desk1.reservations).toHaveLength(1);
      expect(desk1.reservations[0]!.customers).toEqual([
        expect.objectContaining({ id: customerId, email: "ada@example.com" }),
      ]);
      // A free desk must yield [] — not [null] from the LEFT JOIN.
      expect(desk2.reservations).toEqual([]);
    });
  });

  describe("reservation constraints", () => {
    it("should reject an overlapping reservation on the same desk with 409", async () => {
      const token = await tokenFor();
      const c = await createCustomer(token, "a@example.com");
      const first = await jsonRequest(
        "/api/reservations",
        "POST",
        { deskNumber: 1, start: "2026-01-01", end: "2026-12-31", customerIds: [c] },
        token,
      );
      expect(first.status).toBe(201);
      const overlap = await jsonRequest(
        "/api/reservations",
        "POST",
        { deskNumber: 1, start: "2026-06-01", end: "2026-06-30", customerIds: [c] },
        token,
      );
      expect(overlap.status).toBe(409);
    });

    it("should reject an unknown desk and an unknown customer with 400", async () => {
      const token = await tokenFor();
      const c = await createCustomer(token, "a@example.com");
      const unknownDesk = await jsonRequest(
        "/api/reservations",
        "POST",
        { deskNumber: 99, start: "2026-01-01", end: null, customerIds: [c] },
        token,
      );
      expect(unknownDesk.status).toBe(400);
      const unknownCustomer = await jsonRequest(
        "/api/reservations",
        "POST",
        { deskNumber: 1, start: "2026-01-01", end: null, customerIds: [9999] },
        token,
      );
      expect(unknownCustomer.status).toBe(400);
    });

    it("should reject end < start via the DB CHECK (23514) on a partial patch", async () => {
      const token = await tokenFor();
      const c = await createCustomer(token, "a@example.com");
      const created = await jsonRequest(
        "/api/reservations",
        "POST",
        { deskNumber: 1, start: "2026-06-01", end: "2026-06-30", customerIds: [c] },
        token,
      );
      const { id } = (await created.json()) as { id: string };
      // Only `end` is in the patch, so the service can't cross-check against the stored start;
      // the DB CHECK must catch it (23514 -> 400).
      const res = await jsonRequest("/api/reservations/" + id, "PATCH", { end: "2026-05-01" }, token);
      expect(res.status).toBe(400);
    });

    it("should dedupe duplicate customerIds to a single join row", async () => {
      const token = await tokenFor();
      const c = await createCustomer(token, "a@example.com");
      const created = await jsonRequest(
        "/api/reservations",
        "POST",
        { deskNumber: 1, start: "2000-01-01", end: null, customerIds: [c, c, c] },
        token,
      );
      expect(created.status).toBe(201);
      const { rows } = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM reservation_customers");
      expect(rows[0]!.n).toBe(1);
    });

    it("should move a reservation to the unassigned queue when deskNumber is null", async () => {
      const token = await tokenFor();
      const c = await createCustomer(token, "a@example.com");
      const created = await jsonRequest(
        "/api/reservations",
        "POST",
        { deskNumber: 1, start: "2000-01-01", end: null, customerIds: [c] },
        token,
      );
      const { id } = (await created.json()) as { id: string };
      const patched = await jsonRequest("/api/reservations/" + id, "PATCH", { deskNumber: null }, token);
      expect(patched.status).toBe(200);

      const board = (await get("/api/desks", token).then((r) => r.json())) as {
        desks: { number: number; reservations: unknown[] }[];
        unassigned: { id: string }[];
      };
      expect(board.unassigned.map((r) => r.id)).toContain(id);
      expect(board.desks.find((d) => d.number === 1)!.reservations).toEqual([]);
    });
  });
});
