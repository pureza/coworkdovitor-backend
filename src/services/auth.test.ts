import { afterEach, describe, expect, it, vi } from "vitest";
import { UnauthorizedError, ValidationError } from "../errors.js";

const findUserByEmail = vi.fn();
const findUserById = vi.fn();
const bumpTokenVersion = vi.fn();
vi.mock("../repositories/users.js", () => ({ findUserByEmail, findUserById, bumpTokenVersion }));

const verifyPassword = vi.fn();
vi.mock("../auth/password.js", () => ({ verifyPassword }));

const signJwt = vi.fn();
const verifyJwt = vi.fn();
vi.mock("../auth/jwt.js", () => ({ signJwt, verifyJwt }));

const svc = await import("./auth.js");

const RECORD = {
  id: 5,
  name: "Staff",
  email: "staff@example.com",
  passwordHash: "$argon2id$stored",
  tokenVersion: 2,
  disabled: false,
  createdAt: "2026-01-01T00:00:00.000Z",
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("login", () => {
  it("should reject an invalid email format", async () => {
    await expect(svc.login("not-an-email", "password123456")).rejects.toThrow(ValidationError);
    expect(findUserByEmail).not.toHaveBeenCalled();
  });

  it("should reject an empty password", async () => {
    await expect(svc.login("a@b.com", "")).rejects.toThrow(ValidationError);
  });

  it("should return a token and the safe user on success", async () => {
    findUserByEmail.mockResolvedValue(RECORD);
    verifyPassword.mockResolvedValue(true);
    signJwt.mockResolvedValue("signed.jwt.token");

    const result = await svc.login("Staff@Example.com", "right-password");

    expect(findUserByEmail).toHaveBeenCalledWith("staff@example.com");
    expect(signJwt).toHaveBeenCalledWith({ sub: 5, email: "staff@example.com", ver: 2 });
    expect(result.token).toBe("signed.jwt.token");
    expect(result.user).toEqual({
      id: 5,
      name: "Staff",
      email: "staff@example.com",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(result.user).not.toHaveProperty("passwordHash");
  });

  it("should still run verifyPassword when no user exists (constant time) and return 401", async () => {
    findUserByEmail.mockResolvedValue(null);
    verifyPassword.mockResolvedValue(false);
    await expect(svc.login("ghost@example.com", "whatever12345")).rejects.toThrow(UnauthorizedError);
    expect(verifyPassword).toHaveBeenCalledTimes(1);
  });

  it("should reject a wrong password with the generic error", async () => {
    findUserByEmail.mockResolvedValue(RECORD);
    verifyPassword.mockResolvedValue(false);
    await expect(svc.login("staff@example.com", "wrong")).rejects.toThrow("Invalid credentials");
  });

  it("should reject a disabled account even with the right password", async () => {
    findUserByEmail.mockResolvedValue({ ...RECORD, disabled: true });
    verifyPassword.mockResolvedValue(true);
    await expect(svc.login("staff@example.com", "right-password")).rejects.toThrow(UnauthorizedError);
  });
});

describe("authenticate", () => {
  it("should return the safe user for a valid token", async () => {
    verifyJwt.mockResolvedValue({ sub: 5, email: "staff@example.com", ver: 2, iat: 1, exp: 2 });
    findUserById.mockResolvedValue(RECORD);
    const user = await svc.authenticate("a.b.c");
    expect(user.id).toBe(5);
    expect(user).not.toHaveProperty("passwordHash");
  });

  it("should reject when the token fails to verify", async () => {
    verifyJwt.mockRejectedValue(new Error("bad sig"));
    await expect(svc.authenticate("bad")).rejects.toThrow(UnauthorizedError);
  });

  it("should reject when the ver claim is stale (token revoked)", async () => {
    verifyJwt.mockResolvedValue({ sub: 5, email: "staff@example.com", ver: 1, iat: 1, exp: 2 });
    findUserById.mockResolvedValue(RECORD);
    await expect(svc.authenticate("a.b.c")).rejects.toThrow(UnauthorizedError);
  });

  it("should reject when the user is disabled", async () => {
    verifyJwt.mockResolvedValue({ sub: 5, email: "staff@example.com", ver: 2, iat: 1, exp: 2 });
    findUserById.mockResolvedValue({ ...RECORD, disabled: true });
    await expect(svc.authenticate("a.b.c")).rejects.toThrow(UnauthorizedError);
  });

  it("should reject when the user no longer exists", async () => {
    verifyJwt.mockResolvedValue({ sub: 99, email: "x@y.com", ver: 0, iat: 1, exp: 2 });
    findUserById.mockResolvedValue(null);
    await expect(svc.authenticate("a.b.c")).rejects.toThrow(UnauthorizedError);
  });
});

describe("logout", () => {
  it("should bump the token version to revoke all tokens", async () => {
    bumpTokenVersion.mockResolvedValue(true);
    await svc.logout(5);
    expect(bumpTokenVersion).toHaveBeenCalledWith(5);
  });
});
