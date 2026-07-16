import { afterEach, describe, expect, it, vi } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../errors.js";

const repoListCustomers = vi.fn();
const insertCustomer = vi.fn();
const updateCustomer = vi.fn();
vi.mock("../repositories/customers.js", () => ({
  listCustomers: repoListCustomers,
  insertCustomer,
  updateCustomer,
}));

const svc = await import("./customers.js");

const CUSTOMER = { id: 1, name: "Ada", email: "ada@example.com", createdAt: "2026-01-01T00:00:00.000Z" };

afterEach(() => {
  repoListCustomers.mockReset();
  insertCustomer.mockReset();
  updateCustomer.mockReset();
});

describe("listCustomers", () => {
  it("should default paging, trim a blank search to undefined, and return the envelope", async () => {
    repoListCustomers.mockResolvedValue({ customers: [CUSTOMER], total: 1 });
    const page = await svc.listCustomers({ search: "   " });
    expect(page).toEqual({ customers: [CUSTOMER], total: 1, limit: 50, offset: 0 });
    expect(repoListCustomers).toHaveBeenCalledWith({ search: undefined, limit: 50, offset: 0 });
  });

  it("should clamp limit to 1..100 and pass a trimmed search", async () => {
    repoListCustomers.mockResolvedValue({ customers: [], total: 0 });
    await svc.listCustomers({ search: "  ada ", limit: 500, offset: 3 });
    expect(repoListCustomers).toHaveBeenCalledWith({ search: "ada", limit: 100, offset: 3 });
  });

  it("should reject a negative limit", async () => {
    await expect(svc.listCustomers({ limit: -1 })).rejects.toThrow(ValidationError);
  });

  it("should reject a non-integer offset", async () => {
    await expect(svc.listCustomers({ offset: 1.5 })).rejects.toThrow(ValidationError);
  });
});

describe("createCustomer", () => {
  it("should trim the name and delegate to the repo", async () => {
    insertCustomer.mockResolvedValue(CUSTOMER);
    expect(await svc.createCustomer({ name: "  Ada ", email: "ada@example.com" })).toEqual(CUSTOMER);
    expect(insertCustomer).toHaveBeenCalledWith({ name: "Ada", email: "ada@example.com" });
  });

  it("should reject a blank name", async () => {
    await expect(svc.createCustomer({ name: "   ", email: "ada@example.com" })).rejects.toThrow(ValidationError);
    expect(insertCustomer).not.toHaveBeenCalled();
  });

  it("should reject an invalid email", async () => {
    await expect(svc.createCustomer({ name: "Ada", email: "a@b" })).rejects.toThrow(ValidationError);
  });

  it("should translate a duplicate-email 23505 to ConflictError", async () => {
    insertCustomer.mockRejectedValue({ code: "23505" });
    await expect(svc.createCustomer({ name: "Ada", email: "ada@example.com" })).rejects.toThrow(ConflictError);
  });
});

describe("updateCustomer", () => {
  it("should validate, trim, and pass only the supplied fields", async () => {
    updateCustomer.mockResolvedValue(CUSTOMER);
    await svc.updateCustomer(1, { name: "  Ada " });
    expect(updateCustomer).toHaveBeenCalledWith(1, { name: "Ada" });
  });

  it("should require at least one field", async () => {
    await expect(svc.updateCustomer(1, {})).rejects.toThrow(ValidationError);
    expect(updateCustomer).not.toHaveBeenCalled();
  });

  it("should reject a blank name", async () => {
    await expect(svc.updateCustomer(1, { name: "  " })).rejects.toThrow(ValidationError);
  });

  it("should map a missing row to NotFoundError", async () => {
    updateCustomer.mockResolvedValue(null);
    await expect(svc.updateCustomer(999, { name: "Ada" })).rejects.toThrow(NotFoundError);
  });

  it("should translate a duplicate-email 23505 to ConflictError", async () => {
    updateCustomer.mockRejectedValue({ code: "23505" });
    await expect(svc.updateCustomer(1, { email: "taken@example.com" })).rejects.toThrow(ConflictError);
  });
});
