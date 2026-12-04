"use client";

import type {
  ManualPaymentRecord,
  SessionPayload,
  SubscriptionRecord,
  SubscriptionStatus,
} from "@/domain/types";
import { getLocalDb } from "@/lib/db/dexie";
import type { SubscriptionRepository } from "@/repositories/interfaces";
import { localAuditRepository } from "@/repositories/local/audit-repository";

function buildReceiptNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `RCP-${datePart}-${suffix}`;
}

export class LocalSubscriptionRepository implements SubscriptionRepository {
  async listAllSubscriptions(): Promise<SubscriptionRecord[]> {
    const db = getLocalDb();
    return db.subscriptions.toArray();
  }

  async getByTenantId(tenantId: string): Promise<SubscriptionRecord | null> {
    const db = getLocalDb();
    return (await db.subscriptions.where("tenantId").equals(tenantId).first()) ?? null;
  }

  async listPaymentsByTenant(tenantId: string): Promise<ManualPaymentRecord[]> {
    const db = getLocalDb();
    const rows = await db.payments.where("tenantId").equals(tenantId).toArray();
    return rows.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  }

  async listAllPayments(): Promise<ManualPaymentRecord[]> {
    const db = getLocalDb();
    const rows = await db.payments.toArray();
    return rows.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  }

  async updateStatus(
    subscriptionId: string,
    status: SubscriptionStatus,
    actor: SessionPayload,
    reason?: string
  ): Promise<SubscriptionRecord> {
    if (actor.role !== "super_admin") {
      throw new Error("Only Super Admin can change subscription statuses.");
    }
    const db = getLocalDb();
    const existing = await db.subscriptions.get(subscriptionId);
    if (!existing) {
      throw new Error("Subscription record not found.");
    }
    const now = new Date().toISOString();
    const updated: SubscriptionRecord = {
      ...existing,
      status,
      notes: reason ?? existing.notes,
      updatedAt: now,
    };

    await db.transaction("rw", db.subscriptions, db.clients, async () => {
      await db.subscriptions.put(updated);
      await db.clients.update(existing.tenantId, {
        subscriptionStatus: status,
        updatedAt: now,
      });
    });

    await localAuditRepository.record({
      tenantId: existing.tenantId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "subscription.status_changed",
      entityType: "subscription",
      entityId: subscriptionId,
      summary: `Subscription changed from ${existing.status} to ${status}`,
      metadata: {
        previousStatus: existing.status,
        nextStatus: status,
        reason: reason ?? null,
      },
    });

    return updated;
  }

  async renewSubscription(
    subscriptionId: string,
    params: {
      durationMonths: number;
      newExpiresAt: string;
      cashAmountInr: number;
      notes?: string;
    },
    actor: SessionPayload
  ): Promise<{ subscription: SubscriptionRecord; payment: ManualPaymentRecord }> {
    if (actor.role !== "super_admin") {
      throw new Error("Only Super Admin can renew subscriptions.");
    }
    const db = getLocalDb();
    const existing = await db.subscriptions.get(subscriptionId);
    if (!existing) {
      throw new Error("Subscription record not found.");
    }
    const now = new Date().toISOString();

    const updated: SubscriptionRecord = {
      ...existing,
      durationMonths: params.durationMonths,
      expiresAt: params.newExpiresAt,
      status: "active",
      notes: params.notes ?? existing.notes,
      updatedAt: now,
    };

    const payment: ManualPaymentRecord = {
      id: crypto.randomUUID(),
      tenantId: existing.tenantId,
      subscriptionId,
      amountInr: params.cashAmountInr,
      paymentMethod: "cash",
      receiptNumber: buildReceiptNumber(),
      receivedAt: now,
      notes: params.notes,
      recordedByUserId: actor.userId,
      createdAt: now,
    };

    await db.transaction(
      "rw",
      db.subscriptions,
      db.clients,
      db.payments,
      async () => {
        await db.subscriptions.put(updated);
        await db.clients.update(existing.tenantId, {
          subscriptionStatus: "active",
          updatedAt: now,
        });
        await db.payments.put(payment);
      }
    );

    await localAuditRepository.record({
      tenantId: existing.tenantId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "subscription.renewed",
      entityType: "subscription",
      entityId: subscriptionId,
      summary: `Renewed subscription for ${params.durationMonths} months (Receipt ${payment.receiptNumber})`,
      metadata: {
        cashAmountInr: params.cashAmountInr,
        newExpiresAt: params.newExpiresAt,
      },
    });

    return { subscription: updated, payment };
  }
}

export const localSubscriptionRepository = new LocalSubscriptionRepository();
