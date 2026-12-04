"use client";

import type {
  SyncQueueItem,
  SystemSettingsRecord,
  TenantSettingsRecord,
} from "@/domain/types";
import { tenantSettingsSchema, type TenantSettingsInput } from "@/domain/schemas";
import { getLocalDb } from "@/lib/db/dexie";
import type { SettingsRepository } from "@/repositories/interfaces";

export class LocalSettingsRepository implements SettingsRepository {
  async getTenantSettings(tenantId: string): Promise<TenantSettingsRecord> {
    const db = getLocalDb();
    const existing = await db.tenantSettings.get(tenantId);
    if (existing) return existing;

    const defaults: TenantSettingsRecord = {
      id: tenantId,
      tenantId,
      organizationName: "Workspace Organization",
      defaultState: "",
      defaultDistrict: "",
      defaultConstituency: "",
      locale: "en",
      tablePageSize: 25,
      updatedAt: new Date().toISOString(),
    };
    await db.tenantSettings.put(defaults);
    return defaults;
  }

  async updateTenantSettings(
    tenantId: string,
    input: TenantSettingsInput
  ): Promise<TenantSettingsRecord> {
    const validated = tenantSettingsSchema.parse(input);
    const db = getLocalDb();
    const updated: TenantSettingsRecord = {
      id: tenantId,
      tenantId,
      ...validated,
      updatedAt: new Date().toISOString(),
    };
    await db.tenantSettings.put(updated);
    return updated;
  }

  async getSystemSettings(): Promise<SystemSettingsRecord> {
    const db = getLocalDb();
    const existing = await db.systemSettings.get("global");
    if (existing) return existing;

    const defaults: SystemSettingsRecord = {
      id: "global",
      platformName: "CivicLedger Enterprise",
      defaultTrialDays: 30,
      allowSelfRegistration: false,
      maintenanceMode: false,
      updatedAt: new Date().toISOString(),
    };
    await db.systemSettings.put(defaults);
    return defaults;
  }

  async updateSystemSettings(
    patch: Partial<Omit<SystemSettingsRecord, "id" | "updatedAt">>
  ): Promise<SystemSettingsRecord> {
    const db = getLocalDb();
    const current = await this.getSystemSettings();
    const updated: SystemSettingsRecord = {
      ...current,
      ...patch,
      id: "global",
      allowSelfRegistration: false,
      updatedAt: new Date().toISOString(),
    };
    await db.systemSettings.put(updated);
    return updated;
  }

  async listSyncQueue(tenantId: string): Promise<SyncQueueItem[]> {
    const db = getLocalDb();
    return db.syncQueue.where("tenantId").equals(tenantId).toArray();
  }
}

export const localSettingsRepository = new LocalSettingsRepository();
