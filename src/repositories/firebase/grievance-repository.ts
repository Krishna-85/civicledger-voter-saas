"use client";

import type {
  GrievanceInput,
  GrievanceStatusUpdate,
} from "@/domain/schemas";
import type { GrievanceRecord, SessionPayload } from "@/domain/types";
import type { GrievanceRepository } from "@/repositories/interfaces";

export class FirebaseGrievanceRepository implements GrievanceRepository {
  async listByTenant(_tenantId: string): Promise<GrievanceRecord[]> {
    void _tenantId;
    const res = await fetch("/api/tenant/grievances", { cache: "no-store" });
    const data = (await res.json()) as {
      grievances?: GrievanceRecord[];
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Failed to load grievances.");
    }
    return data.grievances ?? [];
  }

  async create(
    _tenantId: string,
    input: GrievanceInput,
    _actor: Pick<SessionPayload, "userId" | "displayName">
  ): Promise<GrievanceRecord> {
    void _tenantId;
    void _actor;
    const res = await fetch("/api/tenant/grievances", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const data = (await res.json()) as {
      grievance?: GrievanceRecord;
      error?: string;
    };
    if (!res.ok || !data.grievance) {
      throw new Error(data.error || "Failed to log grievance.");
    }
    return data.grievance;
  }

  async updateStatus(
    _tenantId: string,
    grievanceId: string,
    patch: GrievanceStatusUpdate
  ): Promise<GrievanceRecord> {
    void _tenantId;
    const res = await fetch("/api/tenant/grievances", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grievanceId, patch }),
    });
    const data = (await res.json()) as {
      grievance?: GrievanceRecord;
      error?: string;
    };
    if (!res.ok || !data.grievance) {
      throw new Error(data.error || "Failed to update grievance.");
    }
    return data.grievance;
  }

  async delete(_tenantId: string, grievanceId: string): Promise<void> {
    void _tenantId;
    const res = await fetch(
      `/api/tenant/grievances?grievanceId=${encodeURIComponent(grievanceId)}`,
      { method: "DELETE" }
    );
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || "Failed to delete grievance.");
    }
  }
}

export const firebaseGrievanceRepository = new FirebaseGrievanceRepository();
