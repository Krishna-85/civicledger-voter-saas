"use client";

import {
  grievanceInputSchema,
  grievanceStatusUpdateSchema,
  type GrievanceInput,
  type GrievanceStatusUpdate,
} from "@/domain/schemas";
import type { GrievanceRecord, SessionPayload } from "@/domain/types";
import { getLocalDb } from "@/lib/db/dexie";
import type { GrievanceRepository } from "@/repositories/interfaces";

export class LocalGrievanceRepository implements GrievanceRepository {
  async listByTenant(tenantId: string): Promise<GrievanceRecord[]> {
    const db = getLocalDb();
    const rows = await db.grievances
      .where("tenantId")
      .equals(tenantId)
      .toArray();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async create(
    tenantId: string,
    input: GrievanceInput,
    actor: Pick<SessionPayload, "userId" | "displayName">
  ): Promise<GrievanceRecord> {
    const validated = grievanceInputSchema.parse(input);
    const db = getLocalDb();
    const now = new Date().toISOString();
    const record: GrievanceRecord = {
      id: crypto.randomUUID(),
      tenantId,
      citizenName: validated.citizenName,
      citizenPhone: validated.citizenPhone || undefined,
      boothNumber: validated.boothNumber,
      village: validated.village,
      address: validated.address || undefined,
      category: validated.category,
      title: validated.title,
      description: validated.description,
      priority: validated.priority,
      status: "logged",
      reportedByUserId: actor.userId,
      reportedByName: actor.displayName,
      createdAt: now,
      updatedAt: now,
    };
    await db.grievances.put(record);
    return record;
  }

  async updateStatus(
    tenantId: string,
    grievanceId: string,
    patch: GrievanceStatusUpdate
  ): Promise<GrievanceRecord> {
    const validated = grievanceStatusUpdateSchema.parse(patch);
    const db = getLocalDb();
    const existing = await db.grievances.get(grievanceId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Grievance record not found.");
    }
    const now = new Date().toISOString();
    const updated: GrievanceRecord = {
      ...existing,
      status: validated.status,
      resolutionNotes:
        validated.resolutionNotes !== undefined
          ? validated.resolutionNotes || undefined
          : existing.resolutionNotes,
      resolvedAt:
        validated.status === "resolved"
          ? (existing.resolvedAt ?? now)
          : undefined,
      updatedAt: now,
    };
    await db.grievances.put(updated);
    return updated;
  }

  async delete(tenantId: string, grievanceId: string): Promise<void> {
    const db = getLocalDb();
    const existing = await db.grievances.get(grievanceId);
    if (!existing || existing.tenantId !== tenantId) return;
    await db.grievances.delete(grievanceId);
  }
}

export const localGrievanceRepository = new LocalGrievanceRepository();
