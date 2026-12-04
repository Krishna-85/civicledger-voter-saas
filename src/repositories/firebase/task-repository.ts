"use client";

import type { SessionPayload, WorkerTaskRecord } from "@/domain/types";
import {
  workerTaskInputSchema,
  workerTaskStatusUpdateSchema,
  type WorkerTaskInput,
  type WorkerTaskStatusUpdate,
} from "@/domain/schemas";
import type { TaskRepository } from "@/repositories/interfaces";

export class FirebaseTaskRepository implements TaskRepository {
  async listByTenant(
    _tenantId: string,
    _workerEmail?: string
  ): Promise<WorkerTaskRecord[]> {
    void _tenantId;
    void _workerEmail;
    const res = await fetch("/api/tenant/tasks", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to load tasks.");
    }
    return data.tasks as WorkerTaskRecord[];
  }

  async create(
    _tenantId: string,
    input: WorkerTaskInput,
    _actor: Pick<SessionPayload, "userId" | "displayName">
  ): Promise<WorkerTaskRecord> {
    void _tenantId;
    void _actor;
    const parsed = workerTaskInputSchema.parse(input);
    const res = await fetch("/api/tenant/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to assign task.");
    }
    return data.task as WorkerTaskRecord;
  }

  async update(
    _tenantId: string,
    taskId: string,
    patch: Partial<WorkerTaskInput>
  ): Promise<WorkerTaskRecord> {
    void _tenantId;
    const res = await fetch("/api/tenant/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, patch }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to update task.");
    }
    return data.task as WorkerTaskRecord;
  }

  async updateWorkerProgress(
    _tenantId: string,
    taskId: string,
    patch: WorkerTaskStatusUpdate,
    _workerEmail?: string
  ): Promise<WorkerTaskRecord> {
    void _tenantId;
    void _workerEmail;
    const parsed = workerTaskStatusUpdateSchema.parse(patch);
    const res = await fetch("/api/tenant/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, workerUpdate: parsed }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to update task progress.");
    }
    return data.task as WorkerTaskRecord;
  }

  async delete(_tenantId: string, taskId: string): Promise<void> {
    void _tenantId;
    const res = await fetch(
      `/api/tenant/tasks?taskId=${encodeURIComponent(taskId)}`,
      { method: "DELETE" }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Failed to delete task.");
    }
  }
}

export const firebaseTaskRepository = new FirebaseTaskRepository();
