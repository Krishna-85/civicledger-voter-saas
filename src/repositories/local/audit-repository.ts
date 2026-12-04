"use client";

import type { AuditLogRecord } from "@/domain/types";
import { getLocalDb } from "@/lib/db/dexie";
import type { AuditRepository } from "@/repositories/interfaces";

export class LocalAuditRepository implements AuditRepository {
  async record(
    entry: Omit<AuditLogRecord, "id" | "createdAt">
  ): Promise<AuditLogRecord> {
    const db = getLocalDb();
    const record: AuditLogRecord = {
      ...entry,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    await db.auditLogs.put(record);
    return record;
  }

  async listGlobal(limit = 100): Promise<AuditLogRecord[]> {
    const db = getLocalDb();
    return db.auditLogs.orderBy("createdAt").reverse().limit(limit).toArray();
  }

  async listByTenant(tenantId: string, limit = 100): Promise<AuditLogRecord[]> {
    const db = getLocalDb();
    const rows = await db.auditLogs
      .where("tenantId")
      .equals(tenantId)
      .toArray();
    return rows
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }
}

export const localAuditRepository = new LocalAuditRepository();
