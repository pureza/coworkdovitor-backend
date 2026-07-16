import { afterEach, describe, expect, it, vi } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../errors.js";

const createReservation = vi.fn();
const updateReservation = vi.fn();
const deleteReservation = vi.fn();
vi.mock("../repositories/reservations.js", () => ({
  createReservation,
  updateReservation,
  deleteReservation,
}));

const svc = await import("./reservations.js");

const DRAFT = { deskNumber: 1, start: "2026-01-01", end: "2026-01-10", customerIds: [1] };

afterEach(() => {
  createReservation.mockReset();
  updateReservation.mockReset();
  deleteReservation.mockReset();
});

describe("createReservation", () => {
  it("should validate then delegate to the repo", async () => {
    createReservation.mockResolvedValue({ id: "res-1" });
    expect(await svc.createReservation(DRAFT)).toEqual({ id: "res-1" });
    expect(createReservation).toHaveBeenCalledWith(DRAFT);
  });

  it("should reject empty customerIds", async () => {
    await expect(svc.createReservation({ ...DRAFT, customerIds: [] })).rejects.toThrow(ValidationError);
    expect(createReservation).not.toHaveBeenCalled();
  });

  it("should reject a malformed start date", async () => {
    await expect(svc.createReservation({ ...DRAFT, start: "nope" })).rejects.toThrow(ValidationError);
  });

  it("should reject end before start", async () => {
    await expect(svc.createReservation({ ...DRAFT, start: "2026-02-01", end: "2026-01-01" })).rejects.toThrow(
      ValidationError,
    );
  });

  it("should accept an open-ended reservation (end null)", async () => {
    createReservation.mockResolvedValue({ id: "res-2" });
    await svc.createReservation({ ...DRAFT, end: null });
    expect(createReservation).toHaveBeenCalled();
  });

  it("should translate a 23P01 overlap to ConflictError", async () => {
    createReservation.mockRejectedValue({ code: "23P01" });
    await expect(svc.createReservation(DRAFT)).rejects.toThrow(ConflictError);
  });

  it('should translate a 23503 desk FK to "Unknown desk" ValidationError', async () => {
    createReservation.mockRejectedValue({ code: "23503", constraint: "reservations_desk_fk" });
    await expect(svc.createReservation(DRAFT)).rejects.toThrow(/Unknown desk/);
  });

  it('should translate a 23503 customer FK to "Unknown customer" ValidationError', async () => {
    createReservation.mockRejectedValue({
      code: "23503",
      constraint: "reservation_customers_customer_fk",
    });
    await expect(svc.createReservation(DRAFT)).rejects.toThrow(/Unknown customer/);
  });
});

describe("updateReservation", () => {
  it("should require at least one field", async () => {
    await expect(svc.updateReservation("res-1", {})).rejects.toThrow(ValidationError);
    expect(updateReservation).not.toHaveBeenCalled();
  });

  it("should reject empty customerIds", async () => {
    await expect(svc.updateReservation("res-1", { customerIds: [] })).rejects.toThrow(ValidationError);
  });

  it("should reject a malformed start date", async () => {
    await expect(svc.updateReservation("res-1", { start: "nope" })).rejects.toThrow(ValidationError);
  });

  it("should reject end before start when both are patched", async () => {
    await expect(svc.updateReservation("res-1", { start: "2026-02-01", end: "2026-01-01" })).rejects.toThrow(
      ValidationError,
    );
  });

  it("should delegate a valid patch to the repo", async () => {
    updateReservation.mockResolvedValue(true);
    await svc.updateReservation("res-1", { deskNumber: null });
    expect(updateReservation).toHaveBeenCalledWith("res-1", { deskNumber: null });
  });

  it("should map a missing reservation to NotFoundError", async () => {
    updateReservation.mockResolvedValue(false);
    await expect(svc.updateReservation("missing", { start: "2026-02-01" })).rejects.toThrow(NotFoundError);
  });

  it("should translate a 23P01 overlap to ConflictError", async () => {
    updateReservation.mockRejectedValue({ code: "23P01" });
    await expect(svc.updateReservation("res-1", { deskNumber: 2 })).rejects.toThrow(ConflictError);
  });
});

describe("deleteReservation", () => {
  it("should resolve when a row was deleted", async () => {
    deleteReservation.mockResolvedValue(true);
    await expect(svc.deleteReservation("res-1")).resolves.toBeUndefined();
  });

  it("should map a missing reservation to NotFoundError", async () => {
    deleteReservation.mockResolvedValue(false);
    await expect(svc.deleteReservation("missing")).rejects.toThrow(NotFoundError);
  });
});
