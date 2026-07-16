import { afterEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../db/pool.js", () => ({ pool: { query } }));

const repo = await import("./users.js");

const CREATED = new Date("2026-01-02T03:04:05.678Z");
const AUTH_ROW = {
  id: 5,
  name: "Staff",
  email: "staff@example.com",
  password_hash: "$argon2id$hash",
  token_version: 2,
  disabled: false,
  created_at: CREATED,
};

afterEach(() => {
  query.mockReset();
});

describe("findUserByEmail", () => {
  it("should map the full auth record including passwordHash", async () => {
    query.mockResolvedValue({ rows: [AUTH_ROW] });
    expect(await repo.findUserByEmail("staff@example.com")).toEqual({
      id: 5,
      name: "Staff",
      email: "staff@example.com",
      passwordHash: "$argon2id$hash",
      tokenVersion: 2,
      disabled: false,
      createdAt: "2026-01-02T03:04:05.678Z",
    });
    expect(query).toHaveBeenCalledWith(expect.any(String), ["staff@example.com"]);
  });

  it("should return null when no user matches", async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await repo.findUserByEmail("none@example.com")).toBeNull();
  });
});

describe("findUserById", () => {
  it("should look up by id", async () => {
    query.mockResolvedValue({ rows: [AUTH_ROW] });
    const record = await repo.findUserById(5);
    expect(record?.id).toBe(5);
    expect(query).toHaveBeenCalledWith(expect.any(String), [5]);
  });
});

describe("insertUser", () => {
  it("should return the safe user without a password hash", async () => {
    query.mockResolvedValue({
      rows: [{ id: 5, name: "Staff", email: "staff@example.com", created_at: CREATED }],
    });
    const user = await repo.insertUser({
      name: "Staff",
      email: "staff@example.com",
      passwordHash: "$argon2id$hash",
    });
    expect(user).toEqual({
      id: 5,
      name: "Staff",
      email: "staff@example.com",
      createdAt: "2026-01-02T03:04:05.678Z",
    });
    expect(user).not.toHaveProperty("passwordHash");
    expect(query).toHaveBeenCalledWith(expect.any(String), ["Staff", "staff@example.com", "$argon2id$hash"]);
  });
});

describe("bumpTokenVersion / updateUserPassword / setUserDisabled", () => {
  it("should report true when a row was affected", async () => {
    query.mockResolvedValue({ rowCount: 1 });
    expect(await repo.bumpTokenVersion(5)).toBe(true);
    expect(await repo.updateUserPassword(5, "$argon2id$new")).toBe(true);
    expect(await repo.setUserDisabled(5, true)).toBe(true);
  });

  it("should report false when no row matched", async () => {
    query.mockResolvedValue({ rowCount: 0 });
    expect(await repo.bumpTokenVersion(999)).toBe(false);
    expect(await repo.updateUserPassword(999, "$argon2id$new")).toBe(false);
    expect(await repo.setUserDisabled(999, false)).toBe(false);
  });
});
