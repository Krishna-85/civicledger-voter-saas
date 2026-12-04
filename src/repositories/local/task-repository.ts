"use client";

import type { SessionPayload, WorkerTaskRecord } from "@/domain/types";
import {
  workerTaskInputSchema,
  workerTaskStatusUpdateSchema,
  type WorkerTaskInput,
  type WorkerTaskStatusUpdate,
} from "@/domain/schemas";
import { getLocalDb } from "@/lib/db/dexie";
import type { TaskRepository } from "@/repositories/interfaces";

export class LocalTaskRepository implements TaskRepository {
  async listByTenant(
    tenantId: string,
    workerEmail?: string
  ): Promise<WorkerTaskRecord[]> {
    const db = getLocalDb();
    let list = await db.tasks.where("tenantId").equals(tenantId).toArray();
    if (workerEmail) {
      const target = workerEmail.toLowerCase();
      list = list.filter(
        (t) => t.assignedWorkerEmail.toLowerCase() === target
      );
    }
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async create(
    tenantId: string,
    input: WorkerTaskInput,
    actor: Pick<SessionPayload, "userId" | "displayName">
  ): Promise<WorkerTaskRecord> {
    const parsed = workerTaskInputSchema.parse(input);
    const db = getLocalDb();
    const now = new Date().toISOString();
    const record: WorkerTaskRecord = {
      id: crypto.randomUUID(),
      tenantId,
      title: parsed.title,
      description: parsed.description ?? "",
      taskType: parsed.taskType,
      priority: parsed.priority,
      status: parsed.status,
      assignedWorkerId: parsed.assignedWorkerId,
      assignedWorkerName: parsed.assignedWorkerName,
      assignedWorkerEmail: parsed.assignedWorkerEmail.toLowerCase(),
      assignedBoothNumber: parsed.assignedBoothNumber ?? "",
      targetCount: parsed.targetCount,
      completedCount: parsed.completedCount ?? 0,
      dueDate: parsed.dueDate ?? "",
      workerNotes: parsed.workerNotes ?? "",
      createdByUserId: actor.userId,
      createdByName: actor.displayName,
      createdAt: now,
      updatedAt: now,
      completedAt: parsed.status === "completed" ? now : undefined,
    };
    await db.tasks.add(record);
    return record;
  }

  async update(
    tenantId: string,
    taskId: string,
    patch: Partial<WorkerTaskInput>
  ): Promise<WorkerTaskRecord> {
    const db = getLocalDb();
    const existing = await db.tasks.get(taskId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Task not found in this workspace.");
    }
    const now = new Date().toISOString();
    const nextStatus = patch.status ?? existing.status;
    const updated: WorkerTaskRecord = {
      ...existing,
      ...patch,
      assignedWorkerEmail: (
        patch.assignedWorkerEmail ?? existing.assignedWorkerEmail
      ).toLowerCase(),
      status: nextStatus,
      updatedAt: now,
      completedAt:
        nextStatus === "completed" ? existing.completedAt ?? now : undefined,
    };
    await db.tasks.put(updated);
    return updated;
  }

  async updateWorkerProgress(
    tenantId: string,
    taskId: string,
    patch: WorkerTaskStatusUpdate,
    workerEmail?: string
  ): Promise<WorkerTaskRecord> {
    const parsed = workerTaskStatusUpdateSchema.parse(patch);
    const db = getLocalDb();
    const existing = await db.tasks.get(taskId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Task not found in this workspace.");
    }
    if (
      workerEmail &&
      existing.assignedWorkerEmail.toLowerCase() !== workerEmail.toLowerCase()
    ) {
      throw new Error("You can only update tasks assigned to your account.");
    }
    const now = new Date().toISOString();
    const nextStatus = parsed.status ?? existing.status;
    const updated: WorkerTaskRecord = {
      ...existing,
      status: nextStatus,
      completedCount:
        parsed.completedCount !== undefined
          ? parsed.completedCount
          : nextStatus === "completed" && existing.targetCount
            ? existing.targetCount
            : existing.completedCount,
      workerNotes:
        parsed.workerNotes !== undefined
          ? parsed.workerNotes
          : existing.workerNotes,
      updatedAt: now,
      completedAt:
        nextStatus === "completed" ? existing.completedAt ?? now : undefined,
    };
    await db.tasks.put(updated);
    return updated;
  }

  async delete(tenantId: string, taskId: string): Promise<void> {
    const db = getLocalDb();
    const existing = await db.tasks.get(taskId);
    if (!existing || existing.tenantId !== tenantId) return;
    await db.tasks.delete(taskId);
  }
}

export const localTaskRepository = new LocalTaskRepository();
