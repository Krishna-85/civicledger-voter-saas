import type {
  BoothRecord,
  SurveyRecord,
  SurveyResponseRecord,
  SyncQueueItem,
  VoterRecord,
  WorkerRecord,
} from "@/domain/types";
import type { DashboardMetricsSummary } from "@/repositories/interfaces";

export interface TrendBucket {
  date: string;
  label: string;
  votersAdded: number;
  verifiedOrSurveyed: number;
}

export interface BoothStatRow {
  boothNumber: string;
  boothName: string;
  voterCount: number;
  verifiedCount: number;
  sharePercent: number;
}

export interface ComputedInsight {
  id: string;
  category: "growth" | "alert" | "opportunity";
  title: string;
  description: string;
  metricLabel: string;
}

export function computeDashboardSummary(params: {
  voters: VoterRecord[];
  booths: BoothRecord[];
  workers: WorkerRecord[];
  surveys: SurveyRecord[];
  responses: SurveyResponseRecord[];
  syncQueue: SyncQueueItem[];
}): DashboardMetricsSummary {
  const { voters, booths, workers, surveys, responses, syncQueue } = params;

  const villageSet = new Set<string>();
  let completenessTotal = 0;

  for (const v of voters) {
    if (v.village.trim()) {
      villageSet.add(v.village.trim().toLowerCase());
    }
    completenessTotal += v.completenessScore;
  }
  for (const b of booths) {
    if (b.village.trim()) {
      villageSet.add(b.village.trim().toLowerCase());
    }
  }

  const boothSet = new Set<string>(booths.map((b) => b.boothNumber));
  for (const v of voters) {
    if (v.boothNumber.trim()) {
      boothSet.add(v.boothNumber.trim());
    }
  }

  const pendingSyncCount = syncQueue.filter(
    (item) => item.status === "pending" || item.status === "failed"
  ).length;

  return {
    totalVoters: voters.length,
    totalBooths: boothSet.size,
    totalVillages: villageSet.size,
    totalWorkers: workers.length,
    totalSurveys: surveys.length,
    totalSurveyResponses: responses.length,
    averageCompleteness:
      voters.length > 0 ? Math.round(completenessTotal / voters.length) : 0,
    pendingSyncCount,
  };
}

export function computeBoothStats(
  voters: VoterRecord[],
  booths: BoothRecord[]
): BoothStatRow[] {
  const boothNameByNumber = new Map<string, string>();
  for (const b of booths) {
    boothNameByNumber.set(b.boothNumber, b.boothName);
  }

  const counts = new Map<string, { total: number; verified: number }>();
  for (const b of booths) {
    counts.set(b.boothNumber, { total: 0, verified: 0 });
  }
  for (const v of voters) {
    const key = v.boothNumber || "Unassigned";
    const prev = counts.get(key) ?? { total: 0, verified: 0 };
    prev.total += 1;
    if (v.status === "verified") prev.verified += 1;
    counts.set(key, prev);
  }

  const totalVoters = voters.length;
  return Array.from(counts.entries())
    .map(([boothNumber, c]) => ({
      boothNumber,
      boothName: boothNameByNumber.get(boothNumber) ?? `Booth ${boothNumber}`,
      voterCount: c.total,
      verifiedCount: c.verified,
      sharePercent:
        totalVoters > 0 ? Math.round((c.total / totalVoters) * 100) : 0,
    }))
    .sort((a, b) => b.voterCount - a.voterCount);
}

export function computeTrendSeries(
  voters: VoterRecord[],
  responses: SurveyResponseRecord[],
  days: 7 | 30 | 90,
  now: Date = new Date()
): TrendBucket[] {
  const buckets = new Map<string, TrendBucket>();
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - (days - 1));

  for (let i = 0; i < days; i += 1) {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    const iso = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString("en-IN", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    buckets.set(iso, {
      date: iso,
      label,
      votersAdded: 0,
      verifiedOrSurveyed: 0,
    });
  }

  for (const v of voters) {
    const dayKey = v.createdAt.slice(0, 10);
    const bucket = buckets.get(dayKey);
    if (bucket) {
      bucket.votersAdded += 1;
      if (v.status === "verified") {
        bucket.verifiedOrSurveyed += 1;
      }
    }
  }

  for (const r of responses) {
    const dayKey = r.submittedAt.slice(0, 10);
    const bucket = buckets.get(dayKey);
    if (bucket) {
      bucket.verifiedOrSurveyed += 1;
    }
  }

  return Array.from(buckets.values());
}

export function computeOperationalInsights(params: {
  summary: DashboardMetricsSummary;
  voters: VoterRecord[];
  booths: BoothRecord[];
}): ComputedInsight[] {
  const { summary, voters, booths } = params;
  const duplicateFlagged = voters.filter(
    (v) => v.status === "flagged_duplicate"
  ).length;
  const missingEpic = voters.filter((v) => !v.epicId?.trim()).length;

  return [
    {
      id: "growth",
      category: "growth",
      title: "Record Coverage",
      metricLabel: `${summary.totalVoters} voters · ${summary.totalBooths} booths`,
      description:
        summary.totalVoters > 0
          ? `Indexed across ${summary.totalVillages} distinct villages with ${summary.totalSurveyResponses} survey responses recorded.`
          : "No voter records stored yet. Import a CSV/XLSX roll or add voters to track growth.",
    },
    {
      id: "alert",
      category: "alert",
      title: "Data Quality & Duplicates",
      metricLabel: `${duplicateFlagged} flagged · ${missingEpic} missing EPIC`,
      description:
        duplicateFlagged > 0 || missingEpic > 0
          ? `${duplicateFlagged} potential duplicate records and ${missingEpic} records without EPIC IDs need review.`
          : "No duplicate flags or missing EPIC alerts detected in current tenant records.",
    },
    {
      id: "opportunity",
      category: "opportunity",
      title: "Field Operations Readiness",
      metricLabel: `${summary.averageCompleteness}% avg completeness`,
      description:
        booths.length === 0 || summary.totalWorkers === 0
          ? "Configure booths and assign authorized field workers to begin structured verification."
          : `${summary.totalWorkers} registered workers across ${booths.length} configured booths.`,
    },
  ];
}
