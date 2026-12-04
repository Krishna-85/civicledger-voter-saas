"use client";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  updateDoc,
} from "firebase/firestore";
import type {
  ManualPaymentRecord,
  SessionPayload,
  SubscriptionRecord,
  TenantClient,
  UserAccountRecord,
} from "@/domain/types";
import type { CreateClientAccountInput } from "@/domain/schemas";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import type { ClientRepository } from "@/repositories/interfaces";
import { stripUndefined } from "@/repositories/firebase/utils";

export class FirebaseClientRepository implements ClientRepository {
  async listClients(): Promise<TenantClient[]> {
    const db = getFirebaseClientDb();
    const snap = await getDocs(
      query(collection(db, "tenants"), orderBy("createdAt", "desc"))
    );
    return snap.docs.map((d) => d.data() as TenantClient);
  }

  async getClientById(tenantId: string): Promise<TenantClient | null> {
    const db = getFirebaseClientDb();
    const snap = await getDoc(doc(db, "tenants", tenantId));
    return snap.exists() ? (snap.data() as TenantClient) : null;
  }

  async createClientWithSubscription(
    input: CreateClientAccountInput,
    _actor: SessionPayload
  ): Promise<{
    client: TenantClient;
    subscription: SubscriptionRecord;
    payment: ManualPaymentRecord | null;
    account: Omit<UserAccountRecord, "passwordHash" | "passwordSalt">;
  }> {
    void _actor;
    const res = await fetch("/api/admin/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to provision client.");
    }
    return data;
  }

  async updateClientProfile(
    tenantId: string,
    patch: Partial<Pick<TenantClient, "name" | "organizationName" | "phone">>
  ): Promise<TenantClient> {
    const db = getFirebaseClientDb();
    const ref = doc(db, "tenants", tenantId);
    const updatedAt = new Date().toISOString();
    await updateDoc(ref, stripUndefined({ ...patch, updatedAt }));
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error("Client record not found.");
    }
    return snap.data() as TenantClient;
  }

  async resetClientPassword(
    tenantId: string,
    newPassword: string,
    _actor: SessionPayload
  ): Promise<void> {
    void _actor;
    const res = await fetch(`/api/admin/clients/${tenantId}/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || "Failed to reset client password.");
    }
  }
}

export const firebaseClientRepository = new FirebaseClientRepository();
