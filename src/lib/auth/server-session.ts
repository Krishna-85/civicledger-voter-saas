import { type NextRequest } from "next/server";
import type {
  SessionPayload,
  SubscriptionStatus,
  UserRole,
  WorkerPermissionKey,
} from "@/domain/types";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { verifySessionToken } from "@/lib/auth/session-signing";
import { getFirebaseAdminAuth, getFirebaseAdminDb } from "@/lib/firebase/admin";

export const FIREBASE_SESSION_COOKIE_NAME = "cl_fb_session";

export async function getVerifiedServerSession(
  request: NextRequest
): Promise<SessionPayload | null> {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await verifySessionToken(token);
  if (!session) return null;

  if (process.env.NEXT_PUBLIC_DATA_PROVIDER === "firebase") {
    const fbCookie = request.cookies.get(FIREBASE_SESSION_COOKIE_NAME)?.value;
    if (!fbCookie) return null;
    try {
      const decoded = await getFirebaseAdminAuth().verifySessionCookie(
        fbCookie,
        true
      );
      if (decoded.uid !== session.userId) return null;

      const adminDb = getFirebaseAdminDb();
      const userSnap = await adminDb.collection("users").doc(decoded.uid).get();
      const userData = userSnap.data();
      if (!userData || userData.isActive === false) {
        return null;
      }

      const liveRole = (userData.role ?? session.role) as UserRole;
      const liveTenantId = (userData.tenantId ?? null) as string | null;
      const livePermissions = Array.isArray(userData.permissions)
        ? (userData.permissions as WorkerPermissionKey[])
        : session.permissions;

      let liveSubStatus = session.subscriptionStatus;
      if (liveRole !== "super_admin" && liveTenantId) {
        const tenantSnap = await adminDb
          .collection("tenants")
          .doc(liveTenantId)
          .get();
        if (!tenantSnap.exists) return null;
        liveSubStatus =
          (tenantSnap.data()?.subscriptionStatus as
            | SubscriptionStatus
            | undefined) ?? liveSubStatus;
      }

      return {
        ...session,
        role: liveRole,
        tenantId: liveTenantId,
        subscriptionStatus: liveSubStatus,
        ...(livePermissions ? { permissions: livePermissions } : {}),
      };
    } catch {
      return null;
    }
  }

  return session;
}

export async function requireRoleSession(
  request: NextRequest,
  allowedRoles: UserRole[]
): Promise<SessionPayload | null> {
  const session = await getVerifiedServerSession(request);
  if (!session) return null;
  if (!allowedRoles.includes(session.role)) return null;
  return session;
}
