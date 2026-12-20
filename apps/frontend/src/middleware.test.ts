/**
 * @jest-environment node
 */

import { NextRequest } from "next/server";

import { AUTH_ROUTE_RULES, resetRateLimits } from "@/lib/rate-limit";
import { middleware } from "./middleware";

const BASE = "http://localhost:3000";

function makeRequest(
  path: string,
  options: { cookies?: Record<string, string>; headers?: Record<string, string> } = {},
): NextRequest {
  const headers = new Headers(options.headers);
  if (options.cookies) {
    headers.set(
      "cookie",
      Object.entries(options.cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join("; "),
    );
  }
  return new NextRequest(new URL(path, BASE), { headers });
}

function redirectTarget(res: Response): URL | null {
  const location = res.headers.get("location");
  return location ? new URL(location) : null;
}

const SESSION = { __truestamp_session: "token" };

describe("middleware", () => {
  beforeEach(() => {
    resetRateLimits();
  });

  describe("unauthenticated /dashboard/*", () => {
    it("redirects to /login with the original path in ?next=", () => {
      const res = middleware(makeRequest("/dashboard/escrow-dashboard"));
      const target = redirectTarget(res);

      expect(res.status).toBeGreaterThanOrEqual(300);
      expect(res.status).toBeLessThan(400);
      expect(target?.pathname).toBe("/login");
      expect(target?.searchParams.get("next")).toBe("/dashboard/escrow-dashboard");
    });

    it("drops the original query string from the login URL", () => {
      const res = middleware(makeRequest("/dashboard/manager?tab=1"));
      const target = redirectTarget(res);

      expect(target?.pathname).toBe("/login");
      expect(target?.searchParams.get("next")).toBe("/dashboard/manager");
      expect(target?.searchParams.get("tab")).toBeNull();
    });
  });

  describe("public dashboard paths", () => {
    it.each([
      "/dashboard/event",
      "/dashboard/event/search",
      "/dashboard/event/details/123",
      "/dashboard/event/booking/abc/escrow",
    ])("lets %s through without a session", (path) => {
      const res = middleware(makeRequest(path));

      expect(redirectTarget(res)).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    });

    it("does not treat a lookalike prefix as public", () => {
      const res = middleware(makeRequest("/dashboard/events-admin"));

      expect(redirectTarget(res)?.pathname).toBe("/login");
    });
  });

  describe("role-restricted paths", () => {
    it.each([
      ["/dashboard/manager", "user"],
      ["/dashboard/manager/reports", "admin"],
      ["/dashboard/users", "manager"],
      ["/dashboard/admin", ""],
    ])("redirects %s with role %j to /dashboard/escrow-dashboard", (path, role) => {
      const cookies: Record<string, string> = { ...SESSION };
      if (role) cookies.__truestamp_role = role;

      const res = middleware(makeRequest(path, { cookies }));
      const target = redirectTarget(res);

      expect(target?.pathname).toBe("/dashboard/escrow-dashboard");
      expect(target?.search).toBe("");
    });

    it.each([
      ["/dashboard/manager", "manager"],
      ["/dashboard/users", "admin"],
      ["/dashboard/admin/settings", "admin"],
    ])("allows %s for role %s", (path, role) => {
      const res = middleware(
        makeRequest(path, { cookies: { ...SESSION, __truestamp_role: role } }),
      );

      expect(redirectTarget(res)).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    });

    it("allows an authenticated user on an unrestricted dashboard path", () => {
      const res = middleware(makeRequest("/dashboard/escrow-dashboard", { cookies: SESSION }));

      expect(redirectTarget(res)).toBeNull();
    });
  });

  describe("/api/auth/* rate limiting", () => {
    const path = "/api/auth/forgot-password";
    const { limit } = AUTH_ROUTE_RULES[path];

    it("allows requests up to the limit, then returns 429 with Retry-After", async () => {
      const headers = { "x-forwarded-for": "203.0.113.7" };

      for (let i = 0; i < limit; i++) {
        const res = middleware(makeRequest(path, { headers }));
        expect(res.status).not.toBe(429);
      }

      const blocked = middleware(makeRequest(path, { headers }));
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
      await expect(blocked.json()).resolves.toEqual({
        error: "Too many requests. Please try again later.",
      });
    });

    it("tracks limits per client IP", () => {
      for (let i = 0; i < limit; i++) {
        middleware(makeRequest(path, { headers: { "x-forwarded-for": "203.0.113.7" } }));
      }

      const other = middleware(
        makeRequest(path, { headers: { "x-forwarded-for": "198.51.100.2" } }),
      );
      expect(other.status).not.toBe(429);
    });

    it("does not apply the session guard to auth routes", () => {
      const res = middleware(makeRequest("/api/auth/sync-user"));

      expect(redirectTarget(res)).toBeNull();
    });
  });

  it("passes through non-dashboard paths", () => {
    const res = middleware(makeRequest("/about"));

    expect(redirectTarget(res)).toBeNull();
  });
});
