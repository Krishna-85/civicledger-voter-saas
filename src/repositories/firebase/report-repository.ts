"use client";

import { collection, doc, getDocs, setDoc } from "firebase/firestore";
import type {
  AuditLogRecord,
  BoothRecord,
  ImportHistoryRecord,
  SurveyRecord,
  SurveyResponseRecord,
  VoterRecord,
  WorkerRecord,
} from "@/domain/types";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import type {
  DashboardMetricsSummary,
  ReportRepository,
} from "@/repositories/interfaces";
import {
  computeBoothStats,
  computeDashboardSummary,
  computeOperationalInsights,
  computeTrendSeries,
} from "@/features/dashboard/analytics-calc";
import type { ClientDashboardSnapshot } from "@/repositories/local/report-repository";

export class FirebaseReportRepository implements ReportRepository {
  private subCol(tenantId: string, name: string) {
    return collection(getFirebaseClientDb(), "tenants", tenantId, name);
  }

  async getDashboardSummary(tenantId: string): Promise<DashboardMetricsSummary> {
    const [votersSnap, boothsSnap, workersSnap, surveysSnap, responsesSnap] =
      await Promise.all([
        getDocs(this.subCol(tenantId, "voters")),
        getDocs(this.subCol(tenantId, "booths")),
        getDocs(this.subCol(tenantId, "workers")),
        getDocs(this.subCol(tenantId, "surveys")),
        getDocs(this.subCol(tenantId, "surveyResponses")),
      ]);

    return computeDashboardSummary({
      voters: votersSnap.docs.map((d) => d.data() as VoterRecord),
      booths: boothsSnap.docs.map((d) => d.data() as BoothRecord),
      workers: workersSnap.docs.map((d) => d.data() as WorkerRecord),
      surveys: surveysSnap.docs.map((d) => d.data() as SurveyRecord),
      responses: responsesSnap.docs.map((d) => d.data() as SurveyResponseRecord),
      syncQueue: [],
    });
  }

  async getBoothDistribution(
    tenantId: string
  ): Promise<Array<{ boothNumber: string; voterCount: number }>> {
    const [votersSnap, boothsSnap] = await Promise.all([
      getDocs(this.subCol(tenantId, "voters")),
      getDocs(this.subCol(tenantId, "booths")),
    ]);
    return computeBoothStats(
      votersSnap.docs.map((d) => d.data() as VoterRecord),
      boothsSnap.docs.map((d) => d.data() as BoothRecord)
    ).map((b) => ({ boothNumber: b.boothNumber, voterCount: b.voterCount }));
  }

  async getVillageDistribution(
    tenantId: string
  ): Promise<Array<{ village: string; voterCount: number }>> {
    const snap = await getDocs(this.subCol(tenantId, "voters"));
    const map = new Map<string, number>();
    for (const d of snap.docs) {
      const v = d.data() as VoterRecord;
      const key = v.village.trim() || "Unspecified";
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([village, voterCount]) => ({ village, voterCount }))
      .sort((a, b) => b.voterCount - a.voterCount);
  }

  async listImportHistory(tenantId: string): Promise<ImportHistoryRecord[]> {
    const snap = await getDocs(this.subCol(tenantId, "importHistory"));
    return snap.docs
      .map((d) => d.data() as ImportHistoryRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async recordImportHistory(
    record: Omit<ImportHistoryRecord, "id" | "createdAt">
  ): Promise<ImportHistoryRecord> {
    const ref = doc(this.subCol(record.tenantId, "importHistory"));
    const full: ImportHistoryRecord = {
      ...record,
      id: ref.id,
      createdAt: new Date().toISOString(),
    };
    await setDoc(ref, full);
    return full;
  }

  async getClientDashboardSnapshot(
    tenantId: string,
    periodDays: 7 | 30 | 90
  ): Promise<ClientDashboardSnapshot> {
    const [
      votersSnap,
      boothsSnap,
      workersSnap,
      surveysSnap,
      responsesSnap,
      auditSnap,
      importSnap,
    ] = await Promise.all([
      getDocs(this.subCol(tenantId, "voters")).catch(() => ({ docs: [] })),
      getDocs(this.subCol(tenantId, "booths")).catch(() => ({ docs: [] })),
      getDocs(this.subCol(tenantId, "workers")).catch(() => ({ docs: [] })),
      getDocs(this.subCol(tenantId, "surveys")).catch(() => ({ docs: [] })),
      getDocs(this.subCol(tenantId, "surveyResponses")).catch(() => ({
        docs: [],
      })),
      getDocs(this.subCol(tenantId, "auditLogs")).catch(() => ({ docs: [] })),
      getDocs(this.subCol(tenantId, "importHistory")).catch(() => ({
        docs: [],
      })),
    ]);

    const voters = votersSnap.docs.map((d) => d.data() as VoterRecord);
    const booths = boothsSnap.docs.map((d) => d.data() as BoothRecord);
    const workers = workersSnap.docs.map((d) => d.data() as WorkerRecord);
    const surveys = surveysSnap.docs.map((d) => d.data() as SurveyRecord);
    const responses = responsesSnap.docs.map(
      (d) => d.data() as SurveyResponseRecord
    );
    const auditLogs = auditSnap.docs.map((d) => d.data() as AuditLogRecord);
    const importHistory = importSnap.docs.map(
      (d) => d.data() as ImportHistoryRecord
    );

    const summary = computeDashboardSummary({
      voters,
      booths,
      workers,
      surveys,
      responses,
      syncQueue: [],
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

export const firebaseReportRepository = new FirebaseReportRepository();
