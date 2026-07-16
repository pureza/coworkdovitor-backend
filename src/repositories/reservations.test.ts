import { afterEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../db/pool.js", () => ({ pool: { query } }));

const { createReservation, updateReservation, deleteReservation } = await import("./reservations.js");

afterEach(() => {
  query.mockReset();
});

describe("createReservation", () => {
  it("should pass the draft columns and customer ids, and return the new id", async () => {
    query.mockResolvedValue({ rows: [{ id: "res-1" }, { id: "res-1" }] });
    const result = await createReservation({
      deskNumber: 5,
      start: "2026-01-01",
      end: null,
      customerIds: [2, 3],
    });
    expect(result).toEqual({ id: "res-1" });
    expect(query).toHaveBeenCalledWith(expect.any(String), [5, "2026-01-01", null, [2, 3]]);
  });
});

describe("updateReservation", () => {
  it("should send only the desk flag set when patching deskNumber", async () => {
    query.mockResolvedValue({ rows: [{ id: "res-1" }] });
    expect(await updateReservation("res-1", { deskNumber: 7 })).toBe(true);
    expect(query).toHaveBeenCalledWith(expect.any(String), ["res-1", true, 7, false, null, false, null, false, []]);
  });

  it("should send the customers flag and ids when replacing the set", async () => {
    query.mockResolvedValue({ rows: [{ id: "res-1" }] });
    await updateReservation("res-1", { customerIds: [4, 5] });
    expect(query).toHaveBeenCalledWith(expect.any(String), [
      "res-1",
      false,
      null,
      false,
      null,
      false,
      null,
      true,
      [4, 5],
    ]);
  });

  it("should treat deskNumber:null as an assignment to null (unassign)", async () => {
    query.mockResolvedValue({ rows: [{ id: "res-1" }] });
    await updateReservation("res-1", { deskNumber: null });
    expect(query).toHaveBeenCalledWith(expect.any(String), ["res-1", true, null, false, null, false, null, false, []]);
  });

  it("should return false when no row matches the id", async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await updateReservation("missing", { start: "2026-02-01" })).toBe(false);
  });
});

describe("deleteReservation", () => {
  it("should return true when a row was deleted", async () => {
    query.mockResolvedValue({ rowCount: 1 });
    expect(await deleteReservation("res-1")).toBe(true);
    expect(query).toHaveBeenCalledWith(expect.any(String), ["res-1"]);
  });

  it("should return false when nothing was deleted", async () => {
    query.mockResolvedValue({ rowCount: 0 });
    expect(await deleteReservation("missing")).toBe(false);
  });
});
