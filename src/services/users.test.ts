import { afterEach, describe, expect, it, vi } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "../errors.js";

const insertUser = vi.fn();
const updateUserPassword = vi.fn();
const setUserDisabled = vi.fn();
vi.mock("../repositories/users.js", () => ({ insertUser, updateUserPassword, setUserDisabled }));

const hashPassword = vi.fn();
vi.mock("../auth/password.js", () => ({ hashPassword }));

const svc = await import("./users.js");

const USER = { id: 5, name: "Staff", email: "staff@example.com", createdAt: "2026-01-01T00:00:00.000Z" };
const GOOD_PASSWORD = "a-sufficiently-long-password";

afterEach(() => {
  vi.clearAllMocks();
});

describe("createUser", () => {
  it("should hash the password, lowercase the email, and insert", async () => {
    hashPassword.mockResolvedValue("$argon2id$hash");
    insertUser.mockResolvedValue(USER);
    const result = await svc.createUser({
      name: "  Staff ",
      email: "Staff@Example.com",
      password: GOOD_PASSWORD,
    });
    expect(result).toEqual(USER);
    expect(hashPassword).toHaveBeenCalledWith(GOOD_PASSWORD);
    expect(insertUser).toHaveBeenCalledWith({
      name: "Staff",
      email: "staff@example.com",
      passwordHash: "$argon2id$hash",
    });
  });

  it("should reject a blank name", async () => {
    await expect(svc.createUser({ name: "   ", email: "a@b.com", password: GOOD_PASSWORD })).rejects.toThrow(
      ValidationError,
    );
  });

  it("should reject an invalid email", async () => {
    await expect(svc.createUser({ name: "Staff", email: "a@b", password: GOOD_PASSWORD })).rejects.toThrow(
      ValidationError,
    );
  });

  it("should reject a password shorter than the policy minimum", async () => {
    await expect(svc.createUser({ name: "Staff", email: "a@b.com", password: "short" })).rejects.toThrow(
      ValidationError,
    );
    expect(hashPassword).not.toHaveBeenCalled();
  });

  it("should translate a duplicate-email 23505 to ConflictError", async () => {
    hashPassword.mockResolvedValue("$argon2id$hash");
    insertUser.mockRejectedValue({ code: "23505" });
    await expect(svc.createUser({ name: "Staff", email: "a@b.com", password: GOOD_PASSWORD })).rejects.toThrow(
      ConflictError,
    );
  });
});

describe("resetPassword", () => {
  it("should hash and update", async () => {
    hashPassword.mockResolvedValue("$argon2id$new");
    updateUserPassword.mockResolvedValue(true);
    await svc.resetPassword(5, GOOD_PASSWORD);
    expect(updateUserPassword).toHaveBeenCalledWith(5, "$argon2id$new");
  });

  it("should reject a weak password before hashing", async () => {
    await expect(svc.resetPassword(5, "short")).rejects.toThrow(ValidationError);
    expect(hashPassword).not.toHaveBeenCalled();
  });

  it("should map a missing user to NotFoundError", async () => {
    hashPassword.mockResolvedValue("$argon2id$new");
    updateUserPassword.mockResolvedValue(false);
    await expect(svc.resetPassword(999, GOOD_PASSWORD)).rejects.toThrow(NotFoundError);
  });
});

describe("setDisabled", () => {
  it("should delegate to the repo", async () => {
    setUserDisabled.mockResolvedValue(true);
    await svc.setDisabled(5, true);
    expect(setUserDisabled).toHaveBeenCalledWith(5, true);
  });

  it("should map a missing user to NotFoundError", async () => {
    setUserDisabled.mockResolvedValue(false);
    await expect(svc.setDisabled(999, false)).rejects.toThrow(NotFoundError);
  });
});
