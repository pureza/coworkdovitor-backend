import { afterEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../db/pool.js", () => ({ pool: { query } }));

const { listCustomers, insertCustomer, updateCustomer } = await import("./customers.js");

const CREATED = new Date("2026-01-02T03:04:05.678Z");
const ROW = { id: 7, name: "Ada", email: "ada@example.com", created_at: CREATED };
const CUSTOMER = { id: 7, name: "Ada", email: "ada@example.com", createdAt: "2026-01-02T03:04:05.678Z" };

afterEach(() => {
  query.mockReset();
});

describe("listCustomers", () => {
  it("should pass a null pattern when there is no search and map created_at to ISO", async () => {
    query.mockResolvedValue({ rows: [{ ...ROW, total: 1 }] });
    const result = await listCustomers({ limit: 50, offset: 0 });
    expect(result).toEqual({ customers: [CUSTOMER], total: 1 });
    expect(query).toHaveBeenCalledWith(expect.any(String), [null, 50, 0]);
  });

  it("should escape wildcards in the search term and wrap it as a substring pattern", async () => {
    query.mockResolvedValue({ rows: [] });
    await listCustomers({ search: "50%_x", limit: 10, offset: 5 });
    expect(query).toHaveBeenCalledWith(expect.any(String), ["%50\\%\\_x%", 10, 5]);
  });

  it("should report total 0 when nothing matches", async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await listCustomers({ search: "none", limit: 50, offset: 0 })).toEqual({
      customers: [],
      total: 0,
    });
  });
});

describe("insertCustomer", () => {
  it("should insert and map the returned row", async () => {
    query.mockResolvedValue({ rows: [ROW] });
    expect(await insertCustomer({ name: "Ada", email: "ada@example.com" })).toEqual(CUSTOMER);
    expect(query).toHaveBeenCalledWith(expect.any(String), ["Ada", "ada@example.com"]);
  });
});

describe("updateCustomer", () => {
  it("should send presence flags + values and map the returned row", async () => {
    query.mockResolvedValue({ rows: [ROW] });
    expect(await updateCustomer(7, { name: "Ada" })).toEqual(CUSTOMER);
    expect(query).toHaveBeenCalledWith(expect.any(String), [7, true, "Ada", false, null]);
  });

  it("should return null when no row has that id", async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await updateCustomer(999, { email: "x@y.com" })).toBeNull();
    expect(query).toHaveBeenCalledWith(expect.any(String), [999, false, null, true, "x@y.com"]);
  });
});
