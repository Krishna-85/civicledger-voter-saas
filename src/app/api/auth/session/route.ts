import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  subscriptionStatusSchema,
  userRoleSchema,
  workerPermissionKeySchema,
} from "@/domain/schemas";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import {
  signSessionToken,
  verifySessionToken,
} from "@/lib/auth/session-signing";
import { FIREBASE_SESSION_COOKIE_NAME } from "@/lib/auth/server-session";
import { getFirebaseAdminAuth, getFirebaseAdminDb } from "@/lib/firebase/admin";
import type {
  SessionPayload,
  SubscriptionStatus,
  UserRole,
  WorkerPermissionKey,
} from "@/domain/types";

const createLocalSessionSchema = z.object({
  userId: z.string().min(1),
  email: z.string().email(),
  displayName: z.string().min(1),
  role: userRoleSchema,
  tenantId: z.string().nullable(),
  tenantName: z.string().nullable(),
  subscriptionStatus: subscriptionStatusSchema.nullable(),
  permissions: z.array(workerPermissionKeySchema).optional(),
});

const createFirebaseSessionSchema = z.object({
  idToken: z.string().min(10),
});

function isHttpsRequest(request: NextRequest): boolean {
  return (
    request.nextUrl.protocol === "https:" ||
    request.headers.get("x-forwarded-proto") === "https"
  );
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) {
    return NextResponse.json({ session: null, authenticated: false });
  }

  if (process.env.NEXT_PUBLIC_DATA_PROVIDER === "firebase") {
    const fbCookie = request.cookies.get(FIREBASE_SESSION_COOKIE_NAME)?.value;
    if (!fbCookie) {
      return NextResponse.json({ session: null, authenticated: false });
    }
    try {
      const adminAuth = getFirebaseAdminAuth();
      const adminDb = getFirebaseAdminDb();
      const decoded = await adminAuth.verifySessionCookie(fbCookie, true);
      if (decoded.uid !== session.userId) {
        return NextResponse.json({ session: null, authenticated: false });
      }

      const userSnap = await adminDb.collection("users").doc(decoded.uid).get();
      const userData = userSnap.data();
      if (!userData || userData.isActive === false) {
        return NextResponse.json({ session: null, authenticated: false });
      }

      const liveRole = (userData.role ?? session.role) as UserRole;
      const liveTenantId = (userData.tenantId ?? null) as string | null;
      const livePermissions = Array.isArray(userData.permissions)
        ? (userData.permissions as WorkerPermissionKey[])
        : session.permissions;
      let liveSubStatus = session.subscriptionStatus;
      let liveTenantName = session.tenantName;

      if (liveRole !== "super_admin" && liveTenantId) {
        const [tenantSnap, subSnap] = await Promise.all([
          adminDb.collection("tenants").doc(liveTenantId).get(),
          adminDb
            .collection("subscriptions")
            .where("tenantId", "==", liveTenantId)
            .limit(1)
            .get(),
        ]);
        liveTenantName =
          (tenantSnap.data()?.organizationName as string | undefined) ??
          liveTenantName;
        const subDoc = subSnap.docs[0];
        if (subDoc) {
          const subData = subDoc.data();
          liveSubStatus = subData.status as SubscriptionStatus;
          if (
            liveSubStatus === "active" &&
            typeof subData.expiresAt === "string" &&
            new Date(subData.expiresAt).getTime() <= Date.now()
          ) {
            liveSubStatus = "expired";
            const now = new Date().toISOString();
            await Promise.all([
              subDoc.ref.update({ status: "expired", updatedAt: now }),
              adminDb
                .collection("tenants")
                .doc(liveTenantId)
                .update({ subscriptionStatus: "expired", updatedAt: now }),
              adminAuth.setCustomUserClaims(decoded.uid, {
                role: liveRole,
                tenantId: liveTenantId,
                subscriptionStatus: "expired",
              }),
            ]);
          }
        }
      }

      return NextResponse.json({
        session: {
          ...session,
          role: liveRole,
          tenantId: liveTenantId,
          tenantName: liveTenantName,
          subscriptionStatus: liveSubStatus,
          ...(livePermissions ? { permissions: livePermissions } : {}),
        },
        authenticated: true,
      });
    } catch {
      return NextResponse.json({ session: null, authenticated: false });
    }
  }

  return NextResponse.json({ session, authenticated: true });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const isHttps = isHttpsRequest(request);
  const now = new Date();
  const expires = new Date(now.getTime() + 12 * 60 * 60 * 1000);

  if (process.env.NEXT_PUBLIC_DATA_PROVIDER === "firebase") {
    const parsed = createFirebaseSessionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Firebase ID token is required." },
        { status: 400 }
      );
    }

    try {
      const adminAuth = getFirebaseAdminAuth();
      const adminDb = getFirebaseAdminDb();
      const decoded = await adminAuth.verifyIdToken(parsed.data.idToken, true);

      const userSnap = await adminDb.collection("users").doc(decoded.uid).get();
      const userData = userSnap.data();
      if (!userData) {
        return NextResponse.json(
          { error: "User profile is not provisioned in CivicLedger." },
          { status: 403 }
        );
      }
      if (userData.isActive === false) {
        return NextResponse.json(
          { error: "This account has been deactivated." },
          { status: 403 }
        );
      }

      const role = userData.role as UserRole;
      const tenantId = (userData.tenantId ?? null) as string | null;
      let tenantName: string | null = null;
      let subscriptionStatus: SubscriptionStatus | null = null;

      if (role !== "super_admin") {
        if (!tenantId) {
          return NextResponse.json(
            { error: "Account is missing tenant assignment." },
            { status: 403 }
          );
        }
        const [tenantSnap, subSnap] = await Promise.all([
          adminDb.collection("tenants").doc(tenantId).get(),
          adminDb
            .collection("subscriptions")
            .where("tenantId", "==", tenantId)
            .limit(1)
            .get(),
        ]);
        if (!tenantSnap.exists) {
          return NextResponse.json(
            { error: "Organization tenant not found." },
            { status: 403 }
          );
        }
        tenantName =
          (tenantSnap.data()?.organizationName as string | undefined) ?? null;
        const subDoc = subSnap.docs[0];
        subscriptionStatus =
          (subDoc?.data()?.status as SubscriptionStatus | undefined) ??
          (tenantSnap.data()?.subscriptionStatus as SubscriptionStatus | undefined) ??
          "pending_activation";

        if (
          subDoc &&
          subscriptionStatus === "active" &&
          new Date(subDoc.data().expiresAt as string).getTime() <= Date.now()
        ) {
          subscriptionStatus = "expired";
          const nowIso = now.toISOString();
          await Promise.all([
            subDoc.ref.update({ status: "expired", updatedAt: nowIso }),
            tenantSnap.ref.update({
              subscriptionStatus: "expired",
              updatedAt: nowIso,
            }),
          ]);
        }
      }

      const livePermissions = Array.isArray(userData.permissions)
        ? (userData.permissions as WorkerPermissionKey[])
        : undefined;

      // Sync authoritative custom claims onto Firebase Auth token
      await adminAuth.setCustomUserClaims(decoded.uid, {
        role,
        tenantId,
        subscriptionStatus,
        ...(livePermissions ? { permissions: livePermissions } : {}),
      });

      const session: SessionPayload = {
        userId: decoded.uid,
        email: (decoded.email ?? userData.email ?? "").toLowerCase(),
        displayName:
          (userData.displayName as string | undefined) ||
          decoded.name ||
          "Operator",
        role,
        tenantId,
        tenantName,
        subscriptionStatus,
        ...(livePermissions ? { permissions: livePermissions } : {}),
        issuedAt: now.toISOString(),
        expiresAt: expires.toISOString(),
        mode: "firebase",
      };

      const [edgeToken, fbSessionCookie] = await Promise.all([
        signSessionToken(session),
        adminAuth.createSessionCookie(parsed.data.idToken, {
          expiresIn: 12 * 60 * 60 * 1000,
        }),
      ]);

      await adminDb
        .collection("auditLogs")
        .add({
          tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "auth.login",
          entityType: "session",
          entityId: session.userId,
          summary: `Signed in via Firebase Auth (${session.role})`,
          createdAt: now.toISOString(),
        })
        .catch(() => undefined);

      const response = NextResponse.json({ session });
      response.cookies.set({
        name: SESSION_COOKIE_NAME,
        value: edgeToken,
        httpOnly: true,
        sameSite: "lax",
        secure: isHttps,
        path: "/",
        expires,
      });
      response.cookies.set({
        name: FIREBASE_SESSION_COOKIE_NAME,
        value: fbSessionCookie,
        httpOnly: true,
        sameSite: "lax",
        secure: isHttps,
        path: "/",
        expires,
      });
      return response;
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Failed to verify Firebase session.",
        },
        { status: 401 }
      );
    }
  }

  const parsed = createLocalSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const session: SessionPayload = {
    ...parsed.data,
    issuedAt: now.toISOString(),
    expiresAt: expires.toISOString(),
    mode: "local_adapter",
  };

  const token = await signSessionToken(session);
  const response = NextResponse.json({ session });
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    expires,
  });

  return response;
}

export async function DELETE(request: NextRequest) {
  const response = NextResponse.json({ ok: true });
  const isHttps = isHttpsRequest(request);
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 0,
  });
  response.cookies.set({
    name: FIREBASE_SESSION_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 0,
  });
  return response;
}
