"use client";

import type {
  SyncOperation,
  SyncQueueItem,
  UserAccountRecord,
  WorkerRecord,
} from "@/domain/types";
import { workerInputSchema, type WorkerInput } from "@/domain/schemas";
import { hashPassword } from "@/lib/auth/password";
import { getLocalDb } from "@/lib/db/dexie";
import type { WorkerRepository } from "@/repositories/interfaces";

async function enqueueWorkerSync(
  tenantId: string,
  entityId: string,
  operation: SyncOperation,
  payload: unknown
): Promise<void> {
  const db = getLocalDb();
  const now = new Date().toISOString();
  const item: SyncQueueItem = {
    id: crypto.randomUUID(),
    tenantId,
    entityType: "worker",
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

export class LocalWorkerRepository implements WorkerRepository {
  async listByTenant(tenantId: string): Promise<WorkerRecord[]> {
    const db = getLocalDb();
    const rows = await db.workers.where("tenantId").equals(tenantId).toArray();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async create(tenantId: string, input: WorkerInput): Promise<WorkerRecord> {
    const validated = workerInputSchema.parse(input);
    const db = getLocalDb();
    const normalizedEmail = validated.email.toLowerCase();

    const existing = await db.workers
      .where("[tenantId+email]")
      .equals([tenantId, normalizedEmail])
      .first();
    if (existing) {
      throw new Error("A team member with this email already exists.");
    }

    const now = new Date().toISOString();
    const record: WorkerRecord = {
      id: crypto.randomUUID(),
      tenantId,
      name: validated.name,
      email: normalizedEmail,
      phone: validated.phone || undefined,
      role: validated.role,
      assignedArea: validated.assignedArea,
      assignedBoothNumbers: validated.assignedBoothNumbers,
      ...(validated.permissions !== undefined
        ? { permissions: validated.permissions }
        : {}),
      status: validated.status,
      createdAt: now,
      updatedAt: now,
    };

    await db.workers.put(record);
    await enqueueWorkerSync(tenantId, record.id, "create", record);
    return record;
  }

  async createWithLoginAccount(
    tenantId: string,
    input: WorkerInput,
    temporaryPassword: string
  ): Promise<WorkerRecord> {
    if (temporaryPassword.length < 8) {
      throw new Error("Worker password must be at least 8 characters.");
    }
    const db = getLocalDb();
    const normalizedEmail = input.email.trim().toLowerCase();
    const existingUser = await db.users
      .where("email")
      .equals(normalizedEmail)
      .first();
    if (existingUser) {
      throw new Error("An authentication account with this email already exists.");
    }

    const worker = await this.create(tenantId, input);
    const { hashHex, saltHex } = await hashPassword(temporaryPassword);
    const now = new Date().toISOString();
    const account: UserAccountRecord = {
      id: crypto.randomUUID(),
      email: normalizedEmail,
      displayName: worker.name,
      role: worker.role,
      tenantId,
      passwordHash: hashHex,
      passwordSalt: saltHex,
      isActive: worker.status === "active",
      mustResetPassword: true,
      ...(worker.permissions !== undefined
        ? { permissions: worker.permissions }
        : {}),
      createdAt: now,
      updatedAt: now,
    };
    await db.users.put(account);
    return worker;
  }

  async update(
    tenantId: string,
    workerId: string,
    patch: Partial<WorkerInput>
  ): Promise<WorkerRecord> {
    const db = getLocalDb();
    const existing = await db.workers.get(workerId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Worker record not found.");
    }

    const merged = workerInputSchema.parse({
      name: patch.name ?? existing.name,
      email: patch.email ?? existing.email,
      phone: patch.phone !== undefined ? patch.phone : (existing.phone ?? ""),
      role: patch.role ?? existing.role,
      assignedArea: patch.assignedArea ?? existing.assignedArea,
      assignedBoothNumbers:
        patch.assignedBoothNumbers ?? existing.assignedBoothNumbers,
      permissions:
        patch.permissions !== undefined ? patch.permissions : existing.permissions,
      status: patch.status ?? existing.status,
    });

    const updated: WorkerRecord = {
      ...existing,
      ...merged,
      email: merged.email.toLowerCase(),
      phone: merged.phone || undefined,
      ...(merged.permissions !== undefined
        ? { permissions: merged.permissions }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    await db.workers.put(updated);

    const linkedUser = await db.users
      .where("email")
      .equals(existing.email.toLowerCase())
      .first();
    if (linkedUser && linkedUser.tenantId === tenantId) {
      await db.users.update(linkedUser.id, {
        displayName: updated.name,
        role: updated.role,
        isActive: updated.status === "active",
        ...(updated.permissions !== undefined
          ? { permissions: updated.permissions }
          : {}),
        updatedAt: updated.updatedAt,
      });
    }

    await enqueueWorkerSync(tenantId, updated.id, "update", updated);
    return updated;
  }

  async setStatus(
    tenantId: string,
    workerId: string,
    status: WorkerRecord["status"]
  ): Promise<WorkerRecord> {
    return this.update(tenantId, workerId, { status });
  }

  async deleteWorker(tenantId: string, workerId: string): Promise<void> {
    const db = getLocalDb();
    const existing = await db.workers.get(workerId);
    if (!existing || existing.tenantId !== tenantId) return;
    await db.transaction("rw", db.workers, db.users, async () => {
      await db.workers.delete(workerId);
      const linkedUser = await db.users
        .where("email")
        .equals(existing.email.toLowerCase())
        .first();
      if (linkedUser && linkedUser.tenantId === tenantId) {
        await db.users.delete(linkedUser.id);
      }
    });
    await enqueueWorkerSync(tenantId, workerId, "delete", { id: workerId });
  }

  async resetWorkerPassword(
    tenantId: string,
    workerId: string,
    newPassword: string
  ): Promise<void> {
    if (newPassword.length < 8) {
      throw new Error("Worker password must be at least 8 characters.");
    }
    const db = getLocalDb();
    const worker = await db.workers.get(workerId);
    if (!worker || worker.tenantId !== tenantId) {
      throw new Error("Worker record not found.");
    }
    const { hashHex, saltHex } = await hashPassword(newPassword);
    const now = new Date().toISOString();
    const existingUser = await db.users
      .where("email")
      .equals(worker.email.toLowerCase())
      .first();
    if (existingUser) {
      if (existingUser.tenantId !== tenantId) {
        throw new Error("Account belongs to a different organization.");
      }
      await db.users.update(existingUser.id, {
        passwordHash: hashHex,
        passwordSalt: saltHex,
        isActive: worker.status === "active",
        updatedAt: now,
      });
    } else {
      await db.users.put({
        id: crypto.randomUUID(),
        email: worker.email.toLowerCase(),
        displayName: worker.name,
        role: worker.role,
        tenantId,
        passwordHash: hashHex,
        passwordSalt: saltHex,
        isActive: worker.status === "active",
        mustResetPassword: false,
        createdAt: now,
        updatedAt: now,
      });
    }
  }
}

export const localWorkerRepository = new LocalWorkerRepository();
