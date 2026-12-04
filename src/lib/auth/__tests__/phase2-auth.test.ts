import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  signSessionToken,
  verifySessionToken,
} from "@/lib/auth/session-signing";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { middleware } from "@/middleware";
import type { SessionPayload } from "@/domain/types";

function buildSession(overrides: Partial<SessionPayload> = {}): SessionPayload {
  return {
    userId: "user-1",
    email: "client@org.in",
    displayName: "Client Admin",
    role: "client_admin",
    tenantId: "tenant-abc",
    tenantName: "Org Alpha",
    subscriptionStatus: "active",
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    mode: "local_adapter",
    ...overrides,
  };
}

describe("Phase 2 Signed Session & Middleware Enforcement", () => {
  it("signs and verifies session tokens and rejects tampered tokens", async () => {
    const token = await signSessionToken(buildSession());
    const verified = await verifySessionToken(token);
    expect(verified?.userId).toBe("user-1");

    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(await verifySessionToken(tampered)).toBeNull();
  });

  it("blocks tampered cookies and enforces role & subscription gates in middleware", async () => {
    const adminToken = await signSessionToken(
      buildSession({
        role: "super_admin",
        tenantId: null,
        tenantName: null,
        subscriptionStatus: null,
      })
    );
    const activeClientToken = await signSessionToken(buildSession());
    const suspendedClientToken = await signSessionToken(
      buildSession({ subscriptionStatus: "suspended" })
    );

    // Super Admin allowed on /admin, redirected away from /app
    const adminReq = new NextRequest("http://localhost:3000/admin", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
    });
    const adminRes = await middleware(adminReq);
    expect(adminRes.status).toBe(200);

    const adminToAppReq = new NextRequest("http://localhost:3000/app", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
    });
    const adminToAppRes = await middleware(adminToAppReq);
    expect(adminToAppRes.headers.get("location")).toContain("/admin");

    // Active client blocked from /admin -> kept inside /app
    const clientToAdminReq = new NextRequest("http://localhost:3000/admin", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${activeClientToken}` },
    });
    const clientToAdminRes = await middleware(clientToAdminReq);
    expect(clientToAdminRes.headers.get("location")).toContain("/app");

    // Suspended client blocked from /admin -> /subscription-blocked
    const suspendedToAdminReq = new NextRequest("http://localhost:3000/admin", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${suspendedClientToken}` },
    });
    const suspendedToAdminRes = await middleware(suspendedToAdminReq);
    expect(suspendedToAdminRes.headers.get("location")).toContain(
      "/subscription-blocked"
    );

    // Already authenticated users visiting /login are routed to their own console
    const adminOnLoginRes = await middleware(
      new NextRequest("http://localhost:3000/login", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
      })
    );
    expect(adminOnLoginRes.headers.get("location")).toContain("/admin");

    const clientOnLoginRes = await middleware(
      new NextRequest("http://localhost:3000/login", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${activeClientToken}` },
      })
    );
    expect(clientOnLoginRes.headers.get("location")).toContain("/app");

    // Unauthenticated users are redirected to /login
    const unauthAppRes = await middleware(
      new NextRequest("http://localhost:3000/app")
    );
    expect(unauthAppRes.headers.get("location")).toContain("/login");

    // Active client allowed on /app
    const activeClientReq = new NextRequest("http://localhost:3000/app", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${activeClientToken}` },
    });
    expect((await middleware(activeClientReq)).status).toBe(200);

    // Suspended client redirected to /subscription-blocked
    const suspendedReq = new NextRequest("http://localhost:3000/app", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${suspendedClientToken}` },
    });
    const suspendedRes = await middleware(suspendedReq);
    expect(suspendedRes.headers.get("location")).toContain(
      "/subscription-blocked"
    );
  });
});
