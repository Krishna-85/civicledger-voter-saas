import type { SessionPayload, SubscriptionStatus, UserRole } from "@/domain/types";

export const SESSION_COOKIE_NAME = "cl_session";

export function isSubscriptionActive(status: SubscriptionStatus | null): boolean {
  return status === "active";
}

export function canAccessAdmin(role: UserRole): boolean {
  return role === "super_admin";
}

export function canAccessClientApp(session: SessionPayload | null): boolean {
  if (!session) return false;
  if (session.role === "super_admin") return false;
  return Boolean(session.tenantId) && isSubscriptionActive(session.subscriptionStatus);
}

/**
 * Synchronous structural parser retained for unit tests and legacy token inspection.
 * Middleware and server handlers must verify HMAC signatures via verifySessionToken().
 */
export function parseSessionCookieValue(raw: string | undefined): SessionPayload | null {
  if (!raw) return null;
  try {
    const decoded = decodeURIComponent(raw);
    const parsed = JSON.parse(decoded) as Partial<SessionPayload>;
    if (
      !parsed ||
      typeof parsed.userId !== "string" ||
      typeof parsed.role !== "string" ||
      typeof parsed.expiresAt !== "string"
    ) {
      return null;
    }
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}
