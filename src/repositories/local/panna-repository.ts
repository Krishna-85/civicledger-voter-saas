"use client";

import { pannaAssignmentInputSchema, type PannaAssignmentInput } from "@/domain/schemas";
import type { PannaAssignmentRecord } from "@/domain/types";
import { getLocalDb } from "@/lib/db/dexie";
import type { PannaRepository } from "@/repositories/interfaces";

export class LocalPannaRepository implements PannaRepository {
  async listByTenant(
    tenantId: string,
    workerEmail?: string
  ): Promise<PannaAssignmentRecord[]> {
    const db = getLocalDb();
    let rows = await db.pannaAssignments
      .where("tenantId")
      .equals(tenantId)
      .toArray();
    if (workerEmail?.trim()) {
      const normalized = workerEmail.trim().toLowerCase();
      rows = rows.filter(
        (r) => r.assignedWorkerEmail.toLowerCase() === normalized
      );
    }
    return rows.sort(
      (a, b) =>
        a.boothNumber.localeCompare(b.boothNumber, undefined, { numeric: true }) ||
        a.serialFrom - b.serialFrom
    );
  }

  async createMany(
    tenantId: string,
    inputs: PannaAssignmentInput[]
  ): Promise<PannaAssignmentRecord[]> {
    const db = getLocalDb();
    const now = new Date().toISOString();
    const records: PannaAssignmentRecord[] = inputs.map((item) => {
      const validated = pannaAssignmentInputSchema.parse(item);
      return {
        id: crypto.randomUUID(),
        tenantId,
        boothNumber: validated.boothNumber,
        pannaName: validated.pannaName,
        serialFrom: validated.serialFrom,
        serialTo: validated.serialTo,
        assignedWorkerId: validated.assignedWorkerId,
        assignedWorkerName: validated.assignedWorkerName,
        assignedWorkerEmail: validated.assignedWorkerEmail.toLowerCase(),
        visitedHouseKeys: [],
        createdAt: now,
        updatedAt: now,
      };
    });
    await db.pannaAssignments.bulkPut(records);
    return records;
  }

  async toggleHouseVisited(
    tenantId: string,
    assignmentId: string,
    houseKey: string,
    visited: boolean,
    workerEmail?: string
  ): Promise<PannaAssignmentRecord> {
    const db = getLocalDb();
    const existing = await db.pannaAssignments.get(assignmentId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Panna assignment not found.");
    }
    if (
      workerEmail &&
      existing.assignedWorkerEmail.toLowerCase() !== workerEmail.toLowerCase()
    ) {
      throw new Error("You can only update Panna batches assigned to your account.");
    }
    const set = new Set(existing.visitedHouseKeys ?? []);
    if (visited) set.add(houseKey);
    else set.delete(houseKey);

    const updated: PannaAssignmentRecord = {
      ...existing,
      visitedHouseKeys: Array.from(set),
      updatedAt: new Date().toISOString(),
    };
    await db.pannaAssignments.put(updated);
    return updated;
  }

  async delete(tenantId: string, assignmentId: string): Promise<void> {
    const db = getLocalDb();
    const existing = await db.pannaAssignments.get(assignmentId);
    if (!existing || existing.tenantId !== tenantId) return;
    await db.pannaAssignments.delete(assignmentId);
  }
}

export const localPannaRepository = new LocalPannaRepository();
