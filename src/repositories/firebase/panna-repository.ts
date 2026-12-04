"use client";

import type { PannaAssignmentInput } from "@/domain/schemas";
import type { PannaAssignmentRecord } from "@/domain/types";
import type { PannaRepository } from "@/repositories/interfaces";

export class FirebasePannaRepository implements PannaRepository {
  async listByTenant(_tenantId: string): Promise<PannaAssignmentRecord[]> {
    void _tenantId;
    const res = await fetch("/api/tenant/panna", { cache: "no-store" });
    const data = (await res.json()) as {
      assignments?: PannaAssignmentRecord[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Failed to load Panna assignments.");
    }
    return data.assignments ?? [];
  }

  async createMany(
    _tenantId: string,
    inputs: PannaAssignmentInput[]
  ): Promise<PannaAssignmentRecord[]> {
    void _tenantId;
    const res = await fetch("/api/tenant/panna", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignments: inputs }),
    });
    const data = (await res.json()) as {
      assignments?: PannaAssignmentRecord[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Failed to create Panna assignments.");
    }
    return data.assignments ?? [];
  }

  async toggleHouseVisited(
    _tenantId: string,
    assignmentId: string,
    houseKey: string,
    visited: boolean
  ): Promise<PannaAssignmentRecord> {
    void _tenantId;
    const res = await fetch("/api/tenant/panna", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId, houseKey, visited }),
    });
    const data = (await res.json()) as {
      assignment?: PannaAssignmentRecord;
      error?: string;
    };
    if (!res.ok || !data.assignment) {
      throw new Error(data.error || "Failed to update house visit status.");
    }
    return data.assignment;
  }

  async delete(_tenantId: string, assignmentId: string): Promise<void> {
    void _tenantId;
    const res = await fetch(
      `/api/tenant/panna?assignmentId=${encodeURIComponent(assignmentId)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || "Failed to delete Panna assignment.");
    }
  }
}

export const firebasePannaRepository = new FirebasePannaRepository();
