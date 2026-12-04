"use client";

import { doc, getDoc, setDoc } from "firebase/firestore";
import type {
  SyncQueueItem,
  SystemSettingsRecord,
  TenantSettingsRecord,
} from "@/domain/types";
import { tenantSettingsSchema, type TenantSettingsInput } from "@/domain/schemas";
import { getLocalDb } from "@/lib/db/dexie";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import type { SettingsRepository } from "@/repositories/interfaces";

export class FirebaseSettingsRepository implements SettingsRepository {
  async getTenantSettings(tenantId: string): Promise<TenantSettingsRecord> {
    const db = getFirebaseClientDb();
    const ref = doc(db, "tenants", tenantId, "settings", "default");
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data() as TenantSettingsRecord;

    const defaults: TenantSettingsRecord = {
      id: "default",
      tenantId,
      organizationName: "Workspace Organization",
      defaultState: "",
      defaultDistrict: "",
      defaultConstituency: "",
      locale: "en",
      tablePageSize: 25,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(ref, defaults).catch(() => undefined);
    return defaults;
  }

  async updateTenantSettings(
    tenantId: string,
    input: TenantSettingsInput
  ): Promise<TenantSettingsRecord> {
    const validated = tenantSettingsSchema.parse(input);
    const db = getFirebaseClientDb();
    const updated: TenantSettingsRecord = {
      id: "default",
      tenantId,
      ...validated,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, "tenants", tenantId, "settings", "default"), updated);
    return updated;
  }

  async getSystemSettings(): Promise<SystemSettingsRecord> {
    const db = getFirebaseClientDb();
    const ref = doc(db, "systemSettings", "global");
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data() as SystemSettingsRecord;

    const defaults: SystemSettingsRecord = {
      id: "global",
      platformName: "CivicLedger Enterprise",
      defaultTrialDays: 30,
      allowSelfRegistration: false,
      maintenanceMode: false,
      updatedAt: new Date().toISOString(),
    };
    return defaults;
  }

  async updateSystemSettings(
    patch: Partial<Omit<SystemSettingsRecord, "id" | "updatedAt">>
  ): Promise<SystemSettingsRecord> {
    const db = getFirebaseClientDb();
    const current = await this.getSystemSettings();
    const updated: SystemSettingsRecord = {
      ...current,
      ...patch,
      id: "global",
      allowSelfRegistration: false,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(doc(db, "systemSettings", "global"), updated);
    return updated;
  }

  async listSyncQueue(tenantId: string): Promise<SyncQueueItem[]> {
    try {
      const db = getLocalDb();
      return await db.syncQueue.where("tenantId").equals(tenantId).toArray();
    } catch {
      return [];
    }
  }
}

export const firebaseSettingsRepository = new FirebaseSettingsRepository();
