"use client";

import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import type {
  ManualPaymentRecord,
  SessionPayload,
  SubscriptionRecord,
  SubscriptionStatus,
} from "@/domain/types";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import type { SubscriptionRepository } from "@/repositories/interfaces";

export class FirebaseSubscriptionRepository implements SubscriptionRepository {
  async listAllSubscriptions(): Promise<SubscriptionRecord[]> {
    const db = getFirebaseClientDb();
    const snap = await getDocs(collection(db, "subscriptions"));
    return snap.docs.map((d) => d.data() as SubscriptionRecord);
  }

  async getByTenantId(tenantId: string): Promise<SubscriptionRecord | null> {
    const db = getFirebaseClientDb();
    const snap = await getDocs(
      query(
        collection(db, "subscriptions"),
        where("tenantId", "==", tenantId),
        limit(1)
      )
    );
    return snap.empty ? null : (snap.docs[0]!.data() as SubscriptionRecord);
  }

  async listPaymentsByTenant(
    tenantId: string
  ): Promise<ManualPaymentRecord[]> {
    const db = getFirebaseClientDb();
    const snap = await getDocs(
      query(collection(db, "payments"), where("tenantId", "==", tenantId))
    );
    return snap.docs
      .map((d) => d.data() as ManualPaymentRecord)
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  }

  async listAllPayments(): Promise<ManualPaymentRecord[]> {
    const db = getFirebaseClientDb();
    const snap = await getDocs(
      query(collection(db, "payments"), orderBy("receivedAt", "desc"))
    );
    return snap.docs.map((d) => d.data() as ManualPaymentRecord);
  }

  async updateStatus(
    subscriptionId: string,
    status: SubscriptionStatus,
    _actor: SessionPayload,
    reason?: string
  ): Promise<SubscriptionRecord> {
    void _actor;
    const res = await fetch(`/api/admin/subscriptions/${subscriptionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_status", status, reason }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to update subscription status.");
    }
    return data.subscription;
  }

  async renewSubscription(
    subscriptionId: string,
    params: {
      durationMonths: number;
      newExpiresAt: string;
      cashAmountInr: number;
      notes?: string;
    },
    _actor: SessionPayload
  ): Promise<{
    subscription: SubscriptionRecord;
    payment: ManualPaymentRecord;
  }> {
    void _actor;
    const res = await fetch(`/api/admin/subscriptions/${subscriptionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "renew", ...params }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to renew subscription.");
    }
    return data;
  }
}

export const firebaseSubscriptionRepository =
  new FirebaseSubscriptionRepository();
