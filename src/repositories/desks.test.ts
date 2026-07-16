import { afterEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../db/pool.js", () => ({ pool: { query } }));
vi.mock("../config/env.js", () => ({ getEnv: () => ({ APP_TIMEZONE: "UTC" }) }));

const { listDesks, listUnassignedReservations } = await import("./desks.js");

afterEach(() => {
  query.mockReset();
});

describe("listDesks", () => {
  it("should map rows to Desk objects", async () => {
    query.mockResolvedValue({ rows: [{ number: 1, reservations: [] }] });
    expect(await listDesks()).toEqual([{ number: 1, reservations: [] }]);
  });

  it("should use active mode (flag true, no bounds, no desk filter) when no dates are given", async () => {
    query.mockResolvedValue({ rows: [] });
    await listDesks();
    expect(query).toHaveBeenCalledWith(expect.any(String), ["UTC", true, null, null, null]);
  });

  it("should use range mode (flag false) and pass bounds + desk number when dates are given", async () => {
    query.mockResolvedValue({ rows: [] });
    await listDesks({ deskNumber: 3, start: "2026-01-01", end: "2026-02-01" });
    expect(query).toHaveBeenCalledWith(expect.any(String), ["UTC", false, "2026-01-01", "2026-02-01", 3]);
  });

  it("should treat a single bound as range mode with the other bound null", async () => {
    query.mockResolvedValue({ rows: [] });
    await listDesks({ start: "2026-01-01" });
    expect(query).toHaveBeenCalledWith(expect.any(String), ["UTC", false, "2026-01-01", null, null]);
  });
});

describe("listUnassignedReservations", () => {
  it("should pass the timezone and return the rows unchanged", async () => {
    const rows = [{ id: "r1", deskNumber: null, start: "2026-01-01", end: null, customers: [] }];
    query.mockResolvedValue({ rows });
    expect(await listUnassignedReservations()).toEqual(rows);
    expect(query).toHaveBeenCalledWith(expect.any(String), ["UTC"]);
  });
});
