import { afterEach, describe, expect, it, vi } from "vitest";
import { NotFoundError, ValidationError } from "../errors.js";

const listDesks = vi.fn();
const listUnassignedReservations = vi.fn();
vi.mock("../repositories/desks.js", () => ({ listDesks, listUnassignedReservations }));

const { getDesk, getOverview } = await import("./desks.js");

afterEach(() => {
  listDesks.mockReset();
  listUnassignedReservations.mockReset();
});

describe("getOverview", () => {
  it("should combine the desks and the unassigned queue", async () => {
    const desks = [{ number: 1, reservations: [] }];
    listDesks.mockResolvedValue(desks);
    listUnassignedReservations.mockResolvedValue([]);
    expect(await getOverview()).toEqual({ desks, unassigned: [] });
    expect(listDesks).toHaveBeenCalledWith();
  });
});

describe("getDesk", () => {
  it("should return the single desk when it exists", async () => {
    const desk = { number: 3, reservations: [] };
    listDesks.mockResolvedValue([desk]);
    expect(await getDesk(3, {})).toEqual(desk);
    expect(listDesks).toHaveBeenCalledWith({ deskNumber: 3, start: undefined, end: undefined });
  });

  it("should throw NotFoundError when the desk number does not exist", async () => {
    listDesks.mockResolvedValue([]);
    await expect(getDesk(99, {})).rejects.toThrow(NotFoundError);
  });

  it("should reject a malformed start date", async () => {
    await expect(getDesk(1, { start: "nope" })).rejects.toThrow(ValidationError);
    expect(listDesks).not.toHaveBeenCalled();
  });

  it("should reject a malformed end date", async () => {
    await expect(getDesk(1, { end: "2026-13-40" })).rejects.toThrow(ValidationError);
  });

  it("should reject start after end", async () => {
    await expect(getDesk(1, { start: "2026-02-01", end: "2026-01-01" })).rejects.toThrow(ValidationError);
  });

  it("should pass valid dates through to the repository", async () => {
    listDesks.mockResolvedValue([{ number: 1, reservations: [] }]);
    await getDesk(1, { start: "2026-01-01", end: "2026-02-01" });
    expect(listDesks).toHaveBeenCalledWith({
      deskNumber: 1,
      start: "2026-01-01",
      end: "2026-02-01",
    });
  });

  it("should treat empty-string dates as absent", async () => {
    listDesks.mockResolvedValue([{ number: 1, reservations: [] }]);
    await getDesk(1, { start: "", end: "" });
    expect(listDesks).toHaveBeenCalledWith({ deskNumber: 1, start: undefined, end: undefined });
  });
});
