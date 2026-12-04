"use client";

import type {
  AuditLogRecord,
  ImportHistoryRecord,
  VoterRecord,
} from "@/domain/types";
import { getLocalDb } from "@/lib/db/dexie";
import type {
  DashboardMetricsSummary,
  ReportRepository,
} from "@/repositories/interfaces";
import {
  computeBoothStats,
  computeDashboardSummary,
  computeOperationalInsights,
  computeTrendSeries,
  type BoothStatRow,
  type ComputedInsight,
  type TrendBucket,
} from "@/features/dashboard/analytics-calc";

export interface ClientDashboardSnapshot {
  summary: DashboardMetricsSummary;
  boothStats: BoothStatRow[];
  recentVoters: VoterRecord[];
  recentActivities: AuditLogRecord[];
  importHistory: ImportHistoryRecord[];
  insights: ComputedInsight[];
  trendSeries: TrendBucket[];
  completenessBuckets: {
    high: number;
    medium: number;
    low: number;
  };
}

export class LocalReportRepository implements ReportRepository {
  async getDashboardSummary(tenantId: string): Promise<DashboardMetricsSummary> {
    const db = getLocalDb();
    const [voters, booths, workers, surveys, responses, syncQueue] =
      await Promise.all([
        db.voters.where("tenantId").equals(tenantId).toArray(),
        db.booths.where("tenantId").equals(tenantId).toArray(),
        db.workers.where("tenantId").equals(tenantId).toArray(),
        db.surveys.where("tenantId").equals(tenantId).toArray(),
        db.surveyResponses.where("tenantId").equals(tenantId).toArray(),
        db.syncQueue.where("tenantId").equals(tenantId).toArray(),
      ]);

    return computeDashboardSummary({
      voters,
      booths,
      workers,
      surveys,
      responses,
      syncQueue,
    });
  }

  async getBoothDistribution(
    tenantId: string
  ): Promise<Array<{ boothNumber: string; voterCount: number }>> {
    const db = getLocalDb();
    const [voters, booths] = await Promise.all([
      db.voters.where("tenantId").equals(tenantId).toArray(),
      db.booths.where("tenantId").equals(tenantId).toArray(),
    ]);
    return computeBoothStats(voters, booths).map((b) => ({
      boothNumber: b.boothNumber,
      voterCount: b.voterCount,
    }));
  }

  async getVillageDistribution(
    tenantId: string
  ): Promise<Array<{ village: string; voterCount: number }>> {
    const db = getLocalDb();
    const voters = await db.voters.where("tenantId").equals(tenantId).toArray();
    const map = new Map<string, number>();
    for (const v of voters) {
      const key = v.village.trim() || "Unspecified";
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([village, voterCount]) => ({ village, voterCount }))
      .sort((a, b) => b.voterCount - a.voterCount);
  }

  async listImportHistory(tenantId: string): Promise<ImportHistoryRecord[]> {
    const db = getLocalDb();
    const rows = await db.importHistory
      .where("tenantId")
      .equals(tenantId)
      .toArray();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async recordImportHistory(
    record: Omit<ImportHistoryRecord, "id" | "createdAt">
  ): Promise<ImportHistoryRecord> {
    const db = getLocalDb();
    const full: ImportHistoryRecord = {
      ...record,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    await db.importHistory.put(full);
    return full;
  }

  async getClientDashboardSnapshot(
    tenantId: string,
    periodDays: 7 | 30 | 90
  ): Promise<ClientDashboardSnapshot> {
    const db = getLocalDb();
    const [
      voters,
      booths,
      workers,
      surveys,
      responses,
      syncQueue,
      auditLogs,
      importHistory,
    ] = await Promise.all([
      db.voters.where("tenantId").equals(tenantId).toArray(),
      db.booths.where("tenantId").equals(tenantId).toArray(),
      db.workers.where("tenantId").equals(tenantId).toArray(),
      db.surveys.where("tenantId").equals(tenantId).toArray(),
      db.surveyResponses.where("tenantId").equals(tenantId).toArray(),
      db.syncQueue.where("tenantId").equals(tenantId).toArray(),
      db.auditLogs.where("tenantId").equals(tenantId).toArray(),
      db.importHistory.where("tenantId").equals(tenantId).toArray(),
    ]);

    const summary = computeDashboardSummary({
      voters,
      booths,
      workers,
      surveys,
      responses,
      syncQueue,
    });

    const boothStats = computeBoothStats(voters, booths);
    const recentVoters = [...voters]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6);
    const recentActivities = [...auditLogs]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 8);
    const sortedImports = [...importHistory]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 5);

    let high = 0;
    let medium = 0;
    let low = 0;
    for (const v of voters) {
      if (v.completenessScore >= 80) high += 1;
      else if (v.completenessScore >= 50) medium += 1;
      else low += 1;
    }

    return {
      summary,
      boothStats,
      recentVoters,
      recentActivities,
      importHistory: sortedImports,
      insights: computeOperationalInsights({ summary, voters, booths }),
      trendSeries: computeTrendSeries(voters, responses, periodDays),
      completenessBuckets: { high, medium, low },
    };
  }
}

export const localReportRepository = new LocalReportRepository();
