import { describe, expect, it } from "vitest";
import { isEmail, isEndOnOrAfterStart, isIsoDate, isNonEmptyIntegerArray, isValidPassword } from "./validation.js";

describe("isEmail", () => {
  it.each(["a@b.co", "user.name@example.com", "x+tag@sub.domain.io"])("should accept %s", (v) => {
    expect(isEmail(v)).toBe(true);
  });

  it.each(["", "a@b", "no-at.com", "two@@at.com", "space @b.co", "a@b .co", "a@bc"])("should reject %s", (v) => {
    expect(isEmail(v)).toBe(false);
  });
});

describe("isIsoDate", () => {
  it.each(["2026-07-17", "2024-02-29", "2000-01-01"])("should accept %s", (v) => {
    expect(isIsoDate(v)).toBe(true);
  });

  it.each(["2026-7-7", "2026-13-01", "2026-00-10", "2026-02-30", "2026-01-32", "nope", "", "2026/07/17"])(
    "should reject %s",
    (v) => {
      expect(isIsoDate(v)).toBe(false);
    },
  );
});

describe("isEndOnOrAfterStart", () => {
  it("should accept end after start", () => {
    expect(isEndOnOrAfterStart("2026-01-01", "2026-12-31")).toBe(true);
  });
  it("should accept equal dates", () => {
    expect(isEndOnOrAfterStart("2026-05-05", "2026-05-05")).toBe(true);
  });
  it("should reject end before start", () => {
    expect(isEndOnOrAfterStart("2026-12-31", "2026-01-01")).toBe(false);
  });
});

describe("isValidPassword", () => {
  it("should reject fewer than 12 characters", () => {
    expect(isValidPassword("a".repeat(11))).toBe(false);
  });
  it("should accept exactly 12 characters", () => {
    expect(isValidPassword("a".repeat(12))).toBe(true);
  });
  it("should accept long passphrases", () => {
    expect(isValidPassword("correct horse battery staple")).toBe(true);
  });
});

describe("isNonEmptyIntegerArray", () => {
  it("should accept a non-empty array of integers", () => {
    expect(isNonEmptyIntegerArray([1, 2, 3])).toBe(true);
  });

  it("should reject an empty array", () => {
    expect(isNonEmptyIntegerArray([])).toBe(false);
  });

  it("should reject non-integer or non-array values", () => {
    expect(isNonEmptyIntegerArray([1, 2.5])).toBe(false);
    expect(isNonEmptyIntegerArray(["1"])).toBe(false);
    expect(isNonEmptyIntegerArray("nope")).toBe(false);
    expect(isNonEmptyIntegerArray(undefined)).toBe(false);
  });
});
