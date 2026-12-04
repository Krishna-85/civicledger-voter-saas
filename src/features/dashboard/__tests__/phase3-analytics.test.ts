import { describe, expect, it } from "vitest";
import {
  computeBoothStats,
  computeDashboardSummary,
  computeOperationalInsights,
  computeTrendSeries,
} from "@/features/dashboard/analytics-calc";
import type { BoothRecord, SurveyResponseRecord, VoterRecord } from "@/domain/types";

function makeVoter(overrides: Partial<VoterRecord> = {}): VoterRecord {
  const now = "2026-12-01T10:00:00.000Z";
  return {
    id: crypto.randomUUID(),
    tenantId: "tenant-1",
    voterName: "Rohan Das",
    normalizedVoterName: "rohan das",
    epicId: "EPIC12345",
    relativeName: "Mahesh Das",
    normalizedRelativeName: "mahesh das",
    relationType: "father",
    age: 34,
    gender: "male",
    state: "UP",
    district: "Lucknow",
    constituency: "Central",
    pollingStation: "School A",
    boothNumber: "101",
    partNumber: "12",
    serialNumber: "45",
    village: "Alambagh",
    houseNumber: "14B",
    address: "14B Alambagh",
    dataSource: "manual",
    status: "active",
    completenessScore: 90,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("Phase 3 Real Analytics Calculations", () => {
  it("computes summary, booth stats, trends, and insights from persistent records", () => {
    const voters: VoterRecord[] = [
      makeVoter({ boothNumber: "101", village: "Alambagh", status: "verified", completenessScore: 100 }),
      makeVoter({ boothNumber: "101", village: "Alambagh", epicId: "", status: "flagged_duplicate", completenessScore: 60 }),
      makeVoter({ boothNumber: "102", village: "Gomti Nagar", completenessScore: 80 }),
    ];

    const booths: BoothRecord[] = [
      {
        id: "b1",
        tenantId: "tenant-1",
        boothNumber: "101",
        boothName: "Primary School North",
        pollingStationName: "School North",
        pollingStationAddress: "Main Rd",
        village: "Alambagh",
        partNumber: "12",
        assignedWorkerIds: [],
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ];

    const responses: SurveyResponseRecord[] = [
      {
        id: "r1",
        tenantId: "tenant-1",
        surveyId: "s1",
        answers: { q1: "Yes" },
        submittedAt: "2026-12-01T12:00:00.000Z",
      },
    ];

    const summary = computeDashboardSummary({
      voters,
      booths,
      workers: [],
      surveys: [],
      responses,
      syncQueue: [],
    });

    expect(summary.totalVoters).toBe(3);
    expect(summary.totalBooths).toBe(2);
    expect(summary.totalVillages).toBe(2);
    expect(summary.totalSurveyResponses).toBe(1);
    expect(summary.averageCompleteness).toBe(80);

    const boothStats = computeBoothStats(voters, booths);
    expect(boothStats[0].boothNumber).toBe("101");
    expect(boothStats[0].voterCount).toBe(2);
    expect(boothStats[0].verifiedCount).toBe(1);

    const trend = computeTrendSeries(
      voters,
      responses,
      7,
      new Date("2026-12-01T15:00:00.000Z")
    );
    expect(trend).toHaveLength(7);
    const todayBucket = trend[trend.length - 1];
    expect(todayBucket.votersAdded).toBe(3);
    expect(todayBucket.verifiedOrSurveyed).toBe(2);

    const insights = computeOperationalInsights({ summary, voters, booths });
    const alertInsight = insights.find((i) => i.category === "alert");
    expect(alertInsight?.metricLabel).toContain("1 flagged");
    expect(alertInsight?.metricLabel).toContain("1 missing EPIC");
  });
});
