"use client";

import { collection, getDocs } from "firebase/firestore";
import type { WorkerRecord } from "@/domain/types";
import type { WorkerInput } from "@/domain/schemas";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import type { WorkerRepository } from "@/repositories/interfaces";

export class FirebaseWorkerRepository implements WorkerRepository {
  async listByTenant(tenantId: string): Promise<WorkerRecord[]> {
    try {
      const res = await fetch("/api/tenant/workers", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { workers?: WorkerRecord[] };
        if (Array.isArray(data.workers)) {
          return data.workers;
        }
      }
    } catch {
      // Fallback to client Firestore SDK below
    }
    const db = getFirebaseClientDb();
    const snap = await getDocs(
      collection(db, "tenants", tenantId, "workers")
    );
    return snap.docs
      .map((d) => d.data() as WorkerRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async create(_tenantId: string, input: WorkerInput): Promise<WorkerRecord> {
    void _tenantId;
    const res = await fetch("/api/tenant/workers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to create worker.");
    return data.worker;
  }

  async createWithLoginAccount(
    _tenantId: string,
    input: WorkerInput,
    temporaryPassword: string
  ): Promise<WorkerRecord> {
    void _tenantId;
    const res = await fetch("/api/tenant/workers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...input, temporaryPassword }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to provision worker.");
    return data.worker;
  }

  async update(
    _tenantId: string,
    workerId: string,
    patch: Partial<WorkerInput>
  ): Promise<WorkerRecord> {
    void _tenantId;
    const res = await fetch("/api/tenant/workers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workerId, patch }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to update worker.");
    return data.worker;
  }

  async setStatus(
    tenantId: string,
    workerId: string,
    status: WorkerRecord["status"]
  ): Promise<WorkerRecord> {
    return this.update(tenantId, workerId, { status });
  }

  async resetWorkerPassword(
    _tenantId: string,
    workerId: string,
    newPassword: string
  ): Promise<void> {
    void _tenantId;
    const res = await fetch("/api/tenant/workers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workerId, newPassword }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || "Failed to reset worker password.");
    }
  }

  async deleteWorker(_tenantId: string, workerId: string): Promise<void> {
    void _tenantId;
    const res = await fetch(
      `/api/tenant/workers?workerId=${encodeURIComponent(workerId)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || "Failed to delete worker.");
    }
  }
}

export const firebaseWorkerRepository = new FirebaseWorkerRepository();
