import { describe, expect, it } from "vitest";
import {
  AppError,
  ConflictError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
  translatePgError,
} from "./errors.js";

describe("AppError hierarchy", () => {
  it.each([
    [new ValidationError("x"), 400],
    [new UnauthorizedError("x"), 401],
    [new NotFoundError("x"), 404],
    [new ConflictError("x"), 409],
    [new TooManyRequestsError("x"), 429],
  ])("should carry its status for %o", (err, status) => {
    expect(err.status).toBe(status);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe("x");
  });

  it("should set name to the concrete subclass", () => {
    expect(new NotFoundError("x").name).toBe("NotFoundError");
  });
});

describe("translatePgError", () => {
  it("should map 23P01 (overlap) to 409 ConflictError", () => {
    expect(() => translatePgError({ code: "23P01" })).toThrow(ConflictError);
  });

  it("should map 23505 (duplicate email) to 409 ConflictError", () => {
    expect(() => translatePgError({ code: "23505" })).toThrow(ConflictError);
  });

  it('should map 23503 on the desk FK to 400 "Unknown desk"', () => {
    const call = () => translatePgError({ code: "23503", constraint: "reservations_desk_fk" });
    expect(call).toThrow(ValidationError);
    expect(call).toThrow("Unknown desk");
  });

  it('should map 23503 on the customer FK to 400 "Unknown customer"', () => {
    const call = () => translatePgError({ code: "23503", constraint: "reservation_customers_customer_fk" });
    expect(call).toThrow(ValidationError);
    expect(call).toThrow("Unknown customer");
  });

  it("should rethrow a 23503 on an unrecognised constraint", () => {
    const original = { code: "23503", constraint: "some_other_fk" };
    expect(() => translatePgError(original)).toThrow(original);
  });

  it("should map 23514 (check violation) to 400 ValidationError", () => {
    expect(() => translatePgError({ code: "23514" })).toThrow(ValidationError);
  });

  it("should rethrow unknown codes and non-pg errors unchanged", () => {
    const boom = new Error("boom");
    expect(() => translatePgError(boom)).toThrow(boom);

    const weird = { code: "99999" };
    expect(() => translatePgError(weird)).toThrow(weird);
  });
});
