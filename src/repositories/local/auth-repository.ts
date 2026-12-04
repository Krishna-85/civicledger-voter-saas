"use client";

import type {
  SessionPayload,
  SubscriptionStatus,
  UserAccountRecord,
} from "@/domain/types";
import { loginSchema, type LoginInput } from "@/domain/schemas";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { getLocalDb } from "@/lib/db/dexie";
import type { AuthRepository } from "@/repositories/interfaces";
import { localAuditRepository } from "@/repositories/local/audit-repository";

export type LiveSessionCheck =
  | { status: "unauthenticated"; session: null }
  | { status: "subscription_blocked"; session: SessionPayload }
  | { status: "authenticated"; session: SessionPayload };

export class LocalAuthRepository implements AuthRepository {
  async hasSuperAdmin(): Promise<boolean> {
    const db = getLocalDb();
    const count = await db.users.where("role").equals("super_admin").count();
    return count > 0;
  }

  async bootstrapSuperAdmin(input: {
    displayName: string;
    email: string;
    password: string;
  }): Promise<SessionPayload> {
    const db = getLocalDb();
    const existing = await this.hasSuperAdmin();
    if (existing) {
      throw new Error(
        "Super Admin already exists. Browser registration of privileged accounts is disabled."
      );
    }

    const validated = loginSchema.parse({
      email: input.email,
      password: input.password,
    });
    if (validated.password.length < 10) {
      throw new Error("Super Admin password must be at least 10 characters.");
    }

    const normalizedEmail = validated.email.toLowerCase();
    const { hashHex, saltHex } = await hashPassword(validated.password);
    const now = new Date().toISOString();

    const user: UserAccountRecord = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      displayName: input.displayName.trim() || "Platform Owner",
      role: "super_admin",
      tenantId: null,
      passwordHash: hashHex,
      passwordSalt: saltHex,
      isActive: true,
      mustResetPassword: false,
      createdAt: now,
      updatedAt: now,
    };

    await db.users.put(user);

    const session = await this.createServerSession({
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      tenantId: null,
      tenantName: null,
      subscriptionStatus: null,
    });

    await localAuditRepository.record({
      tenantId: null,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: "super_admin.initialized",
      entityType: "user",
      entityId: user.id,
      summary: "Initialized local Super Admin account",
    });

    return session;
  }

  async signIn(input: LoginInput): Promise<SessionPayload> {
    const validated = loginSchema.parse(input);
    const normalizedEmail = validated.email.toLowerCase();
    const db = getLocalDb();

    const user = await db.users.where("email").equals(normalizedEmail).first();
    if (!user) {
      throw new Error("Invalid email or password.");
    }
    if (!user.isActive) {
      throw new Error(
        "This account has been deactivated. Contact your administrator."
      );
    }

    const passwordValid = await verifyPassword(
      validated.password,
      user.passwordHash,
      user.passwordSalt
    );
    if (!passwordValid) {
      throw new Error("Invalid email or password.");
    }

    let tenantName: string | null = null;
    let subscriptionStatus: SubscriptionStatus | null = null;

    if (user.role !== "super_admin") {
      if (!user.tenantId) {
        throw new Error(
          "Account is not assigned to an organization tenant. Contact Super Admin."
        );
      }

      const client = await db.clients.get(user.tenantId);
      if (!client) {
        throw new Error(
          "Organization record not found. Contact Super Admin."
        );
      }
      const sub = await db.subscriptions
        .where("tenantId")
        .equals(user.tenantId)
        .first();
      tenantName = client.organizationName;
      subscriptionStatus =
        sub?.status ?? client.subscriptionStatus ?? "pending_activation";

      if (
        sub &&
        sub.status === "active" &&
        new Date(sub.expiresAt).getTime() <= Date.now()
      ) {
        const now = new Date().toISOString();
        subscriptionStatus = "expired";
        await db.transaction("rw", db.subscriptions, db.clients, async () => {
          await db.subscriptions.update(sub.id, {
            status: "expired",
            updatedAt: now,
          });
          await db.clients.update(client.id, {
            subscriptionStatus: "expired",
            updatedAt: now,
          });
        });
        await localAuditRepository.record({
          tenantId: user.tenantId,
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          action: "subscription.auto_expired",
          entityType: "subscription",
          entityId: sub.id,
          summary: `Subscription expired at ${sub.expiresAt}`,
        });
      }
    }

    const session = await this.createServerSession({
      userId: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      tenantId: user.tenantId,
      tenantName,
      subscriptionStatus,
      permissions: user.permissions,
    });

    await localAuditRepository.record({
      tenantId: user.tenantId,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: "auth.login",
      entityType: "session",
      entityId: user.id,
      summary: `Signed in via local adapter (${user.role})`,
    });

    return session;
  }

  /**
   * Cross-checks the signed HttpOnly cookie against live IndexedDB user & subscription state
   * so deactivated workers, suspended tenants, or stale cookies are immediately invalidated.
   */
  async verifyLiveSession(): Promise<LiveSessionCheck> {
    const session = await this.getCurrentSession();
    if (!session) {
      return { status: "unauthenticated", session: null };
    }

    const db = getLocalDb();
    const user = await db.users.get(session.userId);
    if (
      !user ||
      !user.isActive ||
      user.role !== session.role ||
      user.tenantId !== session.tenantId ||
      user.email.toLowerCase() !== session.email.toLowerCase()
    ) {
      await fetch("/api/auth/session", { method: "DELETE" }).catch(
        () => undefined
      );
      return { status: "unauthenticated", session: null };
    }

    if (user.role === "super_admin") {
      return { status: "authenticated", session };
    }

    if (!user.tenantId) {
      await fetch("/api/auth/session", { method: "DELETE" }).catch(
        () => undefined
      );
      return { status: "unauthenticated", session: null };
    }

    const [client, sub] = await Promise.all([
      db.clients.get(user.tenantId),
      db.subscriptions.where("tenantId").equals(user.tenantId).first(),
    ]);

    if (!client) {
      await fetch("/api/auth/session", { method: "DELETE" }).catch(
        () => undefined
      );
      return { status: "unauthenticated", session: null };
    }

    let liveStatus: SubscriptionStatus =
      sub?.status ?? client.subscriptionStatus ?? "pending_activation";

    if (
      sub &&
      liveStatus === "active" &&
      new Date(sub.expiresAt).getTime() <= Date.now()
    ) {
      const now = new Date().toISOString();
      liveStatus = "expired";
      await db.transaction("rw", db.subscriptions, db.clients, async () => {
        await db.subscriptions.update(sub.id, {
          status: "expired",
          updatedAt: now,
        });
        await db.clients.update(client.id, {
          subscriptionStatus: "expired",
          updatedAt: now,
        });
      });
    }

    const permsChanged =
      JSON.stringify(user.permissions ?? null) !==
      JSON.stringify(session.permissions ?? null);

    if (liveStatus !== session.subscriptionStatus || permsChanged) {
      const refreshed = await this.createServerSession({
        userId: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        tenantId: user.tenantId,
        tenantName: client.organizationName,
        subscriptionStatus: liveStatus,
        permissions: user.permissions,
      }).catch(() => ({
        ...session,
        subscriptionStatus: liveStatus,
        permissions: user.permissions,
      }));

      if (liveStatus !== "active") {
        return { status: "subscription_blocked", session: refreshed };
      }
      return { status: "authenticated", session: refreshed };
    }

    if (liveStatus !== "active") {
      return { status: "subscription_blocked", session };
    }

    return { status: "authenticated", session };
  }

  async changeOwnPassword(
    userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    if (newPassword.length < 8) {
      throw new Error("New password must be at least 8 characters.");
    }
    const db = getLocalDb();
    const user = await db.users.get(userId);
    if (!user || !user.isActive) {
      throw new Error("Active user account not found.");
    }
    const valid = await verifyPassword(
      currentPassword,
      user.passwordHash,
      user.passwordSalt
    );
    if (!valid) {
      throw new Error("Current password is incorrect.");
    }
    const { hashHex, saltHex } = await hashPassword(newPassword);
    const now = new Date().toISOString();
    await db.users.update(user.id, {
      passwordHash: hashHex,
      passwordSalt: saltHex,
      mustResetPassword: false,
      updatedAt: now,
    });
    await localAuditRepository.record({
      tenantId: user.tenantId,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.role,
      action: "auth.password_changed",
      entityType: "user",
      entityId: user.id,
      summary: "Updated account password",
    });
  }

  async signOut(): Promise<void> {
    const current = await this.getCurrentSession();
    await fetch("/api/auth/session", { method: "DELETE" });
    if (current) {
      await localAuditRepository
        .record({
          tenantId: current.tenantId,
          actorUserId: current.userId,
          actorEmail: current.email,
          actorRole: current.role,
          action: "auth.logout",
          entityType: "session",
          entityId: current.userId,
          summary: "Signed out of workspace",
        })
        .catch(() => undefined);
    }
  }

  async getCurrentSession(): Promise<SessionPayload | null> {
    const res = await fetch("/api/auth/session", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { session: SessionPayload | null };
    return data.session ?? null;
  }

  private async createServerSession(payload: {
    userId: string;
    email: string;
    displayName: string;
    role: UserAccountRecord["role"];
    tenantId: string | null;
    tenantName: string | null;
    subscriptionStatus: SubscriptionStatus | null;
    permissions?: UserAccountRecord["permissions"];
  }): Promise<SessionPayload> {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(
        err.error || "Failed to establish verified session cookie."
      );
    }
    const data = (await res.json()) as { session: SessionPayload };
    return data.session;
  }
}

export const localAuthRepository = new LocalAuthRepository();
