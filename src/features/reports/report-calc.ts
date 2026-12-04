import type {
  BoothRecord,
  SurveyRecord,
  SurveyResponseRecord,
  VoterRecord,
} from "@/domain/types";

export interface BreakdownBucket {
  label: string;
  count: number;
  percent: number;
}

export interface FullTenantReport {
  totalVoters: number;
  verifiedVoters: number;
  averageCompleteness: number;
  qualityGaps: {
    missingEpic: number;
    missingAge: number;
    missingMobile: number;
    flaggedDuplicates: number;
  };
  genderBreakdown: BreakdownBucket[];
  ageBreakdown: BreakdownBucket[];
  statusBreakdown: BreakdownBucket[];
  boothCoverage: Array<{
    boothNumber: string;
    boothName: string;
    village: string;
    total: number;
    verified: number;
    verifiedPercent: number;
  }>;
  villageDistribution: BreakdownBucket[];
  surveySummary: Array<{
    surveyId: string;
    title: string;
    status: string;
    responseCount: number;
  }>;
}

function toBuckets(
  counts: Array<[string, number]>,
  total: number
): BreakdownBucket[] {
  return counts.map(([label, count]) => ({
    label,
    count,
    percent: total > 0 ? Math.round((count / total) * 100) : 0,
  }));
}

export function computeFullTenantReport(params: {
  voters: VoterRecord[];
  booths: BoothRecord[];
  surveys: SurveyRecord[];
  responses: SurveyResponseRecord[];
}): FullTenantReport {
  const { voters, booths, surveys, responses } = params;
  const totalVoters = voters.length;

  const genderCounts: Record<string, number> = {
    male: 0,
    female: 0,
    other: 0,
    unspecified: 0,
  };
  const ageCounts: Record<string, number> = {
    "18-25": 0,
    "26-35": 0,
    "36-50": 0,
    "51-65": 0,
    "66+": 0,
    Unspecified: 0,
  };
  const statusCounts: Record<string, number> = {
    active: 0,
    verified: 0,
    flagged_duplicate: 0,
    archived: 0,
  };
  const villageMap = new Map<string, number>();
  const boothMap = new Map<string, { total: number; verified: number }>();

  let completenessSum = 0;
  let verifiedVoters = 0;
  let missingEpic = 0;
  let missingAge = 0;
  let missingMobile = 0;
  let flaggedDuplicates = 0;

  for (const b of booths) {
    boothMap.set(b.boothNumber, { total: 0, verified: 0 });
  }

  for (const v of voters) {
    genderCounts[v.gender] = (genderCounts[v.gender] ?? 0) + 1;
    statusCounts[v.status] = (statusCounts[v.status] ?? 0) + 1;
    if (v.status === "verified") verifiedVoters += 1;
    if (v.status === "flagged_duplicate") flaggedDuplicates += 1;
    if (!v.epicId?.trim()) missingEpic += 1;
    if (typeof v.age !== "number") missingAge += 1;
    if (!v.mobileNumber?.trim()) missingMobile += 1;
    completenessSum += v.completenessScore;

    if (typeof v.age !== "number") {
      ageCounts.Unspecified += 1;
    } else if (v.age <= 25) {
      ageCounts["18-25"] += 1;
    } else if (v.age <= 35) {
      ageCounts["26-35"] += 1;
    } else if (v.age <= 50) {
      ageCounts["36-50"] += 1;
    } else if (v.age <= 65) {
      ageCounts["51-65"] += 1;
    } else {
      ageCounts["66+"] += 1;
    }

    const vName = v.village.trim() || "Unspecified";
    villageMap.set(vName, (villageMap.get(vName) ?? 0) + 1);

    const bKey = v.boothNumber.trim() || "Unassigned";
    const bStats = boothMap.get(bKey) ?? { total: 0, verified: 0 };
    bStats.total += 1;
    if (v.status === "verified") bStats.verified += 1;
    boothMap.set(bKey, bStats);
  }

  const boothMeta = new Map(booths.map((b) => [b.boothNumber, b]));
  const boothCoverage = Array.from(boothMap.entries())
    .map(([boothNumber, counts]) => {
      const meta = boothMeta.get(boothNumber);
      return {
        boothNumber,
        boothName: meta?.boothName ?? `Booth ${boothNumber}`,
        village: meta?.village ?? "—",
        total: counts.total,
        verified: counts.verified,
        verifiedPercent:
          counts.total > 0
            ? Math.round((counts.verified / counts.total) * 100)
            : 0,
      };
    })
    .sort((a, b) => b.total - a.total);

  const villageDistribution = toBuckets(
    Array.from(villageMap.entries()).sort((a, b) => b[1] - a[1]),
    totalVoters
  );

  const responseCountBySurvey = new Map<string, number>();
  for (const r of responses) {
    responseCountBySurvey.set(
      r.surveyId,
      (responseCountBySurvey.get(r.surveyId) ?? 0) + 1
    );
  }

  const surveySummary = surveys.map((s) => ({
    surveyId: s.id,
    title: s.title,
    status: s.status,
    responseCount: responseCountBySurvey.get(s.id) ?? 0,
  }));

  return {
    totalVoters,
    verifiedVoters,
    averageCompleteness:
      totalVoters > 0 ? Math.round(completenessSum / totalVoters) : 0,
    qualityGaps: {
      missingEpic,
      missingAge,
      missingMobile,
      flaggedDuplicates,
    },
    genderBreakdown: toBuckets(Object.entries(genderCounts), totalVoters),
    ageBreakdown: toBuckets(Object.entries(ageCounts), totalVoters),
    statusBreakdown: toBuckets(Object.entries(statusCounts), totalVoters),
    boothCoverage,
    villageDistribution,
    surveySummary,
  };
}
