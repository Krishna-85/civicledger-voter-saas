"use client";

import type {
  ManualPaymentRecord,
  SessionPayload,
  SubscriptionRecord,
  TenantClient,
  TenantSettingsRecord,
  UserAccountRecord,
} from "@/domain/types";
import {
  createClientAccountSchema,
  type CreateClientAccountInput,
} from "@/domain/schemas";
import { hashPassword } from "@/lib/auth/password";
import { getLocalDb } from "@/lib/db/dexie";
import type { ClientRepository } from "@/repositories/interfaces";
import { localAuditRepository } from "@/repositories/local/audit-repository";

function buildReceiptNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `RCP-${datePart}-${suffix}`;
}

export class LocalClientRepository implements ClientRepository {
  async listClients(): Promise<TenantClient[]> {
    const db = getLocalDb();
    const rows = await db.clients.toArray();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getClientById(tenantId: string): Promise<TenantClient | null> {
    const db = getLocalDb();
    return (await db.clients.get(tenantId)) ?? null;
  }

  async createClientWithSubscription(
    input: CreateClientAccountInput,
    actor: SessionPayload
  ): Promise<{
    client: TenantClient;
    subscription: SubscriptionRecord;
    payment: ManualPaymentRecord | null;
    account: Omit<UserAccountRecord, "passwordHash" | "passwordSalt">;
  }> {
    if (actor.role !== "super_admin") {
      throw new Error("Only Super Admin can register new tenant clients.");
    }

    const validated = createClientAccountSchema.parse(input);
    const normalizedEmail = validated.email.toLowerCase();
    const db = getLocalDb();

    const existingUser = await db.users
      .where("email")
      .equals(normalizedEmail)
      .first();
    if (existingUser) {
      throw new Error("An account with this email already exists.");
    }

    const { hashHex, saltHex } = await hashPassword(validated.temporaryPassword);
    const now = new Date().toISOString();
    const tenantId = crypto.randomUUID();
    const subscriptionId = crypto.randomUUID();
    const userId = crypto.randomUUID();

    const initialStatus = validated.activateImmediately
      ? "active"
      : "pending_activation";

    const client: TenantClient = {
      id: tenantId,
      name: validated.name,
      organizationName: validated.organizationName,
      email: normalizedEmail,
      phone: validated.phone || undefined,
      subscriptionStatus: initialStatus,
      subscriptionId,
      createdAt: now,
      updatedAt: now,
    };

    const subscription: SubscriptionRecord = {
      id: subscriptionId,
      tenantId,
      planName: validated.planName,
      durationMonths: validated.durationMonths,
      status: initialStatus,
      startDate: validated.startDate,
      expiresAt: validated.expiresAt,
      notes: validated.paymentNotes || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const payment: ManualPaymentRecord | null =
      validated.cashAmountInr > 0
        ? {
            id: crypto.randomUUID(),
            tenantId,
            subscriptionId,
            amountInr: validated.cashAmountInr,
            paymentMethod: "cash",
            receiptNumber: buildReceiptNumber(),
            receivedAt: now,
            notes: validated.paymentNotes || undefined,
            recordedByUserId: actor.userId,
            createdAt: now,
          }
        : null;

    const account: UserAccountRecord = {
      id: userId,
      email: normalizedEmail,
      displayName: validated.name,
      role: "client_admin",
      tenantId,
      passwordHash: hashHex,
      passwordSalt: saltHex,
      isActive: true,
      mustResetPassword: true,
      createdAt: now,
      updatedAt: now,
    };

    const settings: TenantSettingsRecord = {
      id: tenantId,
      tenantId,
      organizationName: validated.organizationName,
      defaultState: "",
      defaultDistrict: "",
      defaultConstituency: "",
      locale: "en",
      tablePageSize: 25,
      updatedAt: now,
    };

    await db.transaction(
      "rw",
      [db.clients, db.subscriptions, db.payments, db.users, db.tenantSettings],
      async () => {
        await db.clients.put(client);
        await db.subscriptions.put(subscription);
        if (payment) {
          await db.payments.put(payment);
        }
        await db.users.put(account);
        await db.tenantSettings.put(settings);
      }
    );

    await localAuditRepository.record({
      tenantId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "client.created",
      entityType: "client",
      entityId: tenantId,
      summary: `Registered client "${client.organizationName}" (${initialStatus})`,
      metadata: {
        planName: subscription.planName,
        durationMonths: subscription.durationMonths,
      },
    });

    if (payment) {
      await localAuditRepository.record({
        tenantId,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: "payment.recorded",
        entityType: "payment",
        entityId: payment.id,
        summary: `Recorded cash payment ₹${payment.amountInr} (${payment.receiptNumber})`,
      });
    }

    const { passwordHash: _ph, passwordSalt: _ps, ...safeAccount } = account;
    void _ph;
    void _ps;

    return {
      client,
      subscription,
      payment,
      account: safeAccount,
    };
  }

  async updateClientProfile(
    tenantId: string,
    patch: Partial<Pick<TenantClient, "name" | "organizationName" | "phone">>
  ): Promise<TenantClient> {
    const db = getLocalDb();
    const existing = await db.clients.get(tenantId);
    if (!existing) {
      throw new Error("Client record not found.");
    }
    const updated: TenantClient = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await db.clients.put(updated);
    return updated;
  }

  async resetClientPassword(
    tenantId: string,
    newPassword: string,
    actor: SessionPayload
  ): Promise<void> {
    if (actor.role !== "super_admin") {
      throw new Error("Only Super Admin can reset client login passwords.");
    }
    if (newPassword.length < 8) {
      throw new Error("Password must be at least 8 characters.");
    }
    const db = getLocalDb();
    const client = await db.clients.get(tenantId);
    if (!client) {
      throw new Error("Client record not found.");
    }

    const clientUser = await db.users
      .where("tenantId")
      .equals(tenantId)
      .filter((u) => u.role === "client_admin")
      .first();

    if (!clientUser) {
      throw new Error("Primary client admin account not found.");
    }

    const { hashHex, saltHex } = await hashPassword(newPassword);
    const now = new Date().toISOString();
    await db.users.update(clientUser.id, {
      passwordHash: hashHex,
      passwordSalt: saltHex,
      mustResetPassword: false,
      updatedAt: now,
    });

    await localAuditRepository.record({
      tenantId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "client.password_reset",
      entityType: "user",
      entityId: clientUser.id,
      summary: `Super Admin updated login password for ${clientUser.email}`,
    });
  }
}

export const localClientRepository = new LocalClientRepository();
