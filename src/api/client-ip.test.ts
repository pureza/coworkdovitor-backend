import type { Context } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";

const getConnInfo = vi.fn();
vi.mock("@hono/node-server/conninfo", () => ({ getConnInfo }));

const { getClientIp } = await import("./client-ip.js");

function ctx(headers: Record<string, string>): Context {
  return { req: { header: (name: string) => headers[name.toLowerCase()] } } as unknown as Context;
}

afterEach(() => {
  getConnInfo.mockReset();
});

describe("getClientIp", () => {
  it("should use the leftmost X-Forwarded-For entry when present", () => {
    expect(getClientIp(ctx({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(getConnInfo).not.toHaveBeenCalled();
  });

  it("should fall back to the socket address when there is no X-Forwarded-For", () => {
    getConnInfo.mockReturnValue({ remote: { address: "198.51.100.4" } });
    expect(getClientIp(ctx({}))).toBe("198.51.100.4");
  });

  it('should return "unknown" when getConnInfo throws (no socket, e.g. app.request)', () => {
    getConnInfo.mockImplementation(() => {
      throw new TypeError("no server");
    });
    expect(getClientIp(ctx({}))).toBe("unknown");
  });

  it('should return "unknown" when the socket address is missing', () => {
    getConnInfo.mockReturnValue({ remote: {} });
    expect(getClientIp(ctx({}))).toBe("unknown");
  });
});
