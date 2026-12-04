"use client";

import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
} from "firebase/firestore";
import type { AuditLogRecord } from "@/domain/types";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import type { AuditRepository } from "@/repositories/interfaces";

export class FirebaseAuditRepository implements AuditRepository {
  async record(
    entry: Omit<AuditLogRecord, "id" | "createdAt">
  ): Promise<AuditLogRecord> {
    const res = await fetch("/api/audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
    });
    if (!res.ok) {
      return {
        ...entry,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
      };
    }
    const data = (await res.json()) as { record: AuditLogRecord };
    return data.record;
  }

  async listGlobal(max = 100): Promise<AuditLogRecord[]> {
    const db = getFirebaseClientDb();
    const snap = await getDocs(
      query(
        collection(db, "auditLogs"),
        orderBy("createdAt", "desc"),
        limit(max)
      )
    );
    return snap.docs.map((d) => d.data() as AuditLogRecord);
  }

  async listByTenant(tenantId: string, max = 100): Promise<AuditLogRecord[]> {
    try {
      const res = await fetch(
        `/api/audit?scope=tenant&tenantId=${encodeURIComponent(tenantId)}&limit=${max}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = (await res.json()) as { records?: AuditLogRecord[] };
        if (Array.isArray(data.records)) {
          return data.records;
        }
      }
    } catch {
      // Fallback to client Firestore SDK
    }
    const db = getFirebaseClientDb();
    const snap = await getDocs(
      query(
        collection(db, "tenants", tenantId, "auditLogs"),
        orderBy("createdAt", "desc"),
        limit(max)
      )
    );
    return snap.docs.map((d) => d.data() as AuditLogRecord);
  }
}

export const firebaseAuditRepository = new FirebaseAuditRepository();
