"use client";

import type {
  BoothRecord,
  SyncOperation,
  SyncQueueItem,
  VoterListRecord,
} from "@/domain/types";
import {
  boothInputSchema,
  voterListInputSchema,
  type BoothInput,
  type VoterListInput,
} from "@/domain/schemas";
import { getLocalDb } from "@/lib/db/dexie";
import type { BoothRepository } from "@/repositories/interfaces";

async function enqueueBoothSync(
  tenantId: string,
  entityType: "booth" | "list",
  entityId: string,
  operation: SyncOperation,
  payload: unknown
): Promise<void> {
  const db = getLocalDb();
  const now = new Date().toISOString();
  const item: SyncQueueItem = {
    id: crypto.randomUUID(),
    tenantId,
    entityType,
    entityId,
    operation,
    payloadJson: JSON.stringify(payload),
    status: "pending",
    retryCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await db.syncQueue.put(item);
}

export class LocalBoothRepository implements BoothRepository {
  async listByTenant(tenantId: string): Promise<BoothRecord[]> {
    const db = getLocalDb();
    const rows = await db.booths.where("tenantId").equals(tenantId).toArray();
    return rows.sort((a, b) =>
      a.boothNumber.localeCompare(b.boothNumber, undefined, { numeric: true })
    );
  }

  async getById(tenantId: string, boothId: string): Promise<BoothRecord | null> {
    const db = getLocalDb();
    const record = await db.booths.get(boothId);
    if (!record || record.tenantId !== tenantId) return null;
    return record;
  }

  async create(tenantId: string, input: BoothInput): Promise<BoothRecord> {
    const validated = boothInputSchema.parse(input);
    const db = getLocalDb();
    const existing = await db.booths
      .where("[tenantId+boothNumber]")
      .equals([tenantId, validated.boothNumber])
      .first();
    if (existing) {
      throw new Error(
        `Booth ${validated.boothNumber} already exists in this workspace.`
      );
    }

    const now = new Date().toISOString();
    const record: BoothRecord = {
      id: crypto.randomUUID(),
      tenantId,
      ...validated,
      mapsUrl: validated.mapsUrl?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };
    await db.booths.put(record);
    await enqueueBoothSync(tenantId, "booth", record.id, "create", record);
    return record;
  }

  async update(
    tenantId: string,
    boothId: string,
    patch: Partial<BoothInput>
  ): Promise<BoothRecord> {
    const db = getLocalDb();
    const existing = await db.booths.get(boothId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Booth record not found.");
    }

    const merged = boothInputSchema.parse({
      boothNumber: patch.boothNumber ?? existing.boothNumber,
      boothName: patch.boothName ?? existing.boothName,
      pollingStationName:
        patch.pollingStationName ?? existing.pollingStationName,
      pollingStationAddress:
        patch.pollingStationAddress ?? existing.pollingStationAddress,
      village: patch.village ?? existing.village,
      partNumber: patch.partNumber ?? existing.partNumber,
      mapsUrl:
        patch.mapsUrl !== undefined ? patch.mapsUrl : (existing.mapsUrl ?? ""),
      assignedWorkerIds: patch.assignedWorkerIds ?? existing.assignedWorkerIds,
      blaName:
        patch.blaName !== undefined ? patch.blaName : (existing.blaName ?? ""),
      blaPhone:
        patch.blaPhone !== undefined ? patch.blaPhone : (existing.blaPhone ?? ""),
      hasRamp: patch.hasRamp !== undefined ? patch.hasRamp : existing.hasRamp,
      hasDrinkingWater:
        patch.hasDrinkingWater !== undefined
          ? patch.hasDrinkingWater
          : existing.hasDrinkingWater,
      hasShade: patch.hasShade !== undefined ? patch.hasShade : existing.hasShade,
      hasElectricity:
        patch.hasElectricity !== undefined
          ? patch.hasElectricity
          : existing.hasElectricity,
      kitReady: patch.kitReady !== undefined ? patch.kitReady : existing.kitReady,
    });

    if (merged.boothNumber !== existing.boothNumber) {
      const dup = await db.booths
        .where("[tenantId+boothNumber]")
        .equals([tenantId, merged.boothNumber])
        .first();
      if (dup && dup.id !== existing.id) {
        throw new Error(
          `Booth ${merged.boothNumber} already exists in this workspace.`
        );
      }
    }

    const updated: BoothRecord = {
      ...existing,
      ...merged,
      updatedAt: new Date().toISOString(),
    };
    await db.booths.put(updated);
    await enqueueBoothSync(tenantId, "booth", updated.id, "update", updated);
    return updated;
  }

  async delete(tenantId: string, boothId: string): Promise<void> {
    const db = getLocalDb();
    const existing = await db.booths.get(boothId);
    if (!existing || existing.tenantId !== tenantId) return;
    await db.booths.delete(boothId);
    await enqueueBoothSync(tenantId, "booth", boothId, "delete", { id: boothId });
  }

  async listVoterLists(tenantId: string): Promise<VoterListRecord[]> {
    const db = getLocalDb();
    const rows = await db.lists.where("tenantId").equals(tenantId).toArray();
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async createVoterList(
    tenantId: string,
    input: VoterListInput
  ): Promise<VoterListRecord> {
    const validated = voterListInputSchema.parse(input);
    const db = getLocalDb();
    const now = new Date().toISOString();
    const record: VoterListRecord = {
      id: crypto.randomUUID(),
      tenantId,
      name: validated.name,
      description: validated.description || undefined,
      voterIds: [],
      createdAt: now,
      updatedAt: now,
    };
    await db.lists.put(record);
    await enqueueBoothSync(tenantId, "list", record.id, "create", record);
    return record;
  }

  async updateVoterListMembers(
    tenantId: string,
    listId: string,
    voterIds: string[]
  ): Promise<VoterListRecord> {
    const db = getLocalDb();
    const existing = await db.lists.get(listId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Voter list not found.");
    }
    const uniqueIds = Array.from(new Set(voterIds));
    const updated: VoterListRecord = {
      ...existing,
      voterIds: uniqueIds,
      updatedAt: new Date().toISOString(),
    };
    await db.lists.put(updated);
    await enqueueBoothSync(tenantId, "list", updated.id, "update", updated);
    return updated;
  }

  async renameVoterList(
    tenantId: string,
    listId: string,
    name: string,
    description?: string
  ): Promise<VoterListRecord> {
    const validated = voterListInputSchema.parse({ name, description });
    const db = getLocalDb();
    const existing = await db.lists.get(listId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Voter list not found.");
    }
    const updated: VoterListRecord = {
      ...existing,
      name: validated.name,
      description: validated.description || undefined,
      updatedAt: new Date().toISOString(),
    };
    await db.lists.put(updated);
    await enqueueBoothSync(tenantId, "list", updated.id, "update", updated);
    return updated;
  }

  async deleteVoterList(tenantId: string, listId: string): Promise<void> {
    const db = getLocalDb();
    const existing = await db.lists.get(listId);
    if (!existing || existing.tenantId !== tenantId) return;
    await db.lists.delete(listId);
    await enqueueBoothSync(tenantId, "list", listId, "delete", { id: listId });
  }
}

export const localBoothRepository = new LocalBoothRepository();
