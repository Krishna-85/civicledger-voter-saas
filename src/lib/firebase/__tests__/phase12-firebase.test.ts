import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { getFirebaseClientConfig } from "@/lib/firebase/config";
import { getFirebaseAdminConfig } from "@/lib/firebase/admin";
import { getDataProviderMode } from "@/repositories";
import { POST as provisionClientPost } from "@/app/api/admin/clients/route";
import { PATCH as patchSubscription } from "@/app/api/admin/subscriptions/[subscriptionId]/route";
import { POST as createWorkerPost } from "@/app/api/tenant/workers/route";
import { signSessionToken } from "@/lib/auth/session-signing";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { FirebaseNotConfiguredError } from "@/repositories/firebase";

describe("Phase 12 Firebase Integration & API Route Guards", () => {
  const originalProvider = process.env.NEXT_PUBLIC_DATA_PROVIDER;
  const originalClientProject = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const originalAdminProject = process.env.FIREBASE_ADMIN_PROJECT_ID;

  afterEach(() => {
    process.env.NEXT_PUBLIC_DATA_PROVIDER = originalProvider;
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = originalClientProject;
    process.env.FIREBASE_ADMIN_PROJECT_ID = originalAdminProject;
  });

  it("returns null configs when Firebase env vars are absent and respects provider switch", () => {
    delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_ADMIN_PROJECT_ID;
    expect(getFirebaseClientConfig()).toBeNull();
    expect(getFirebaseAdminConfig()).toBeNull();
    expect(["local", "firebase"]).toContain(getDataProviderMode());

    const err = new FirebaseNotConfiguredError("TestOp");
    expect(err.name).toBe("FirebaseNotConfiguredError");
  });

  it("rejects unauthenticated or non-super-admin calls to /api/admin/clients and /api/admin/subscriptions", async () => {
    const clientToken = await signSessionToken({
      userId: "u-client",
      email: "client@org.in",
      displayName: "Client",
      role: "client_admin",
      tenantId: "t-1",
      tenantName: "Org",
      subscriptionStatus: "active",
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      mode: "local_adapter",
    });

    const clientReq = new NextRequest("http://localhost:3000/api/admin/clients", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: `${SESSION_COOKIE_NAME}=${clientToken}`,
      },
      body: JSON.stringify({}),
    });
    const res1 = await provisionClientPost(clientReq);
    expect(res1.status).toBe(403);

    const subReq = new NextRequest(
      "http://localhost:3000/api/admin/subscriptions/sub-1",
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: `${SESSION_COOKIE_NAME}=${clientToken}`,
        },
        body: JSON.stringify({ action: "update_status", status: "suspended" }),
      }
    );
    const res2 = await patchSubscription(subReq, {
      params: Promise.resolve({ subscriptionId: "sub-1" }),
    });
    expect(res2.status).toBe(403);
  });

  it("rejects field_worker from provisioning workers on /api/tenant/workers", async () => {
    const workerToken = await signSessionToken({
      userId: "u-worker",
      email: "worker@org.in",
      displayName: "Worker",
      role: "field_worker",
      tenantId: "t-1",
      tenantName: "Org",
      subscriptionStatus: "active",
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      mode: "local_adapter",
    });

    const req = new NextRequest("http://localhost:3000/api/tenant/workers", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: `${SESSION_COOKIE_NAME}=${workerToken}`,
      },
      body: JSON.stringify({}),
    });
    const res = await createWorkerPost(req);
    expect(res.status).toBe(403);
  });
});
