"use client";

import { z } from "zod";
import type {
  BoothRecord,
  SavedSearchFilter,
  SurveyRecord,
  SurveyResponseRecord,
  TenantSettingsRecord,
  VoterListRecord,
  VoterRecord,
  WorkerRecord,
} from "@/domain/types";
import { getLocalDb } from "@/lib/db/dexie";

export const tenantBackupSchema = z.object({
  schemaVersion: z.literal(1),
  exportedAt: z.string(),
  tenantId: z.string().min(1),
  voters: z.array(z.record(z.string(), z.unknown())).default([]),
  booths: z.array(z.record(z.string(), z.unknown())).default([]),
  lists: z.array(z.record(z.string(), z.unknown())).default([]),
  workers: z.array(z.record(z.string(), z.unknown())).default([]),
  surveys: z.array(z.record(z.string(), z.unknown())).default([]),
  surveyResponses: z.array(z.record(z.string(), z.unknown())).default([]),
  savedSearches: z.array(z.record(z.string(), z.unknown())).default([]),
  tenantSettings: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type TenantBackupBundle = {
  schemaVersion: 1;
  exportedAt: string;
  tenantId: string;
  voters: VoterRecord[];
  booths: BoothRecord[];
  lists: VoterListRecord[];
  workers: WorkerRecord[];
  surveys: SurveyRecord[];
  surveyResponses: SurveyResponseRecord[];
  savedSearches: SavedSearchFilter[];
  tenantSettings: TenantSettingsRecord | null;
};

export async function exportTenantBackupBundle(
  tenantId: string
): Promise<TenantBackupBundle> {
  const db = getLocalDb();
  const [
    voters,
    booths,
    lists,
    workers,
    surveys,
    surveyResponses,
    savedSearches,
    tenantSettings,
  ] = await Promise.all([
    db.voters.where("tenantId").equals(tenantId).toArray(),
    db.booths.where("tenantId").equals(tenantId).toArray(),
    db.lists.where("tenantId").equals(tenantId).toArray(),
    db.workers.where("tenantId").equals(tenantId).toArray(),
    db.surveys.where("tenantId").equals(tenantId).toArray(),
    db.surveyResponses.where("tenantId").equals(tenantId).toArray(),
    db.savedSearches.where("tenantId").equals(tenantId).toArray(),
    db.tenantSettings.get(tenantId),
  ]);

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    tenantId,
    voters,
    booths,
    lists,
    workers,
    surveys,
    surveyResponses,
    savedSearches,
    tenantSettings: tenantSettings ?? null,
  };
}

export async function restoreTenantBackupBundle(
  targetTenantId: string,
  rawJson: unknown
): Promise<{
  voters: number;
  booths: number;
  lists: number;
  workers: number;
  surveys: number;
  surveyResponses: number;
}> {
  const parsed = tenantBackupSchema.parse(rawJson);
  const db = getLocalDb();

  const scope = <T extends Record<string, unknown>>(rows: T[]) =>
    rows
      .filter((r) => typeof r.id === "string" && r.id.length > 0)
      .map((r) => ({ ...r, tenantId: targetTenantId }));

  const voters = scope(parsed.voters) as unknown as VoterRecord[];
  const booths = scope(parsed.booths) as unknown as BoothRecord[];
  const lists = scope(parsed.lists) as unknown as VoterListRecord[];
  const workers = scope(parsed.workers) as unknown as WorkerRecord[];
  const surveys = scope(parsed.surveys) as unknown as SurveyRecord[];
  const surveyResponses = scope(
    parsed.surveyResponses
  ) as unknown as SurveyResponseRecord[];
  const savedSearches = scope(
    parsed.savedSearches
  ) as unknown as SavedSearchFilter[];

  await db.transaction(
    "rw",
    [
      db.voters,
      db.booths,
      db.lists,
      db.workers,
      db.surveys,
      db.surveyResponses,
      db.savedSearches,
      db.tenantSettings,
    ],
    async () => {
      await Promise.all([
        db.voters.where("tenantId").equals(targetTenantId).delete(),
        db.booths.where("tenantId").equals(targetTenantId).delete(),
        db.lists.where("tenantId").equals(targetTenantId).delete(),
        db.workers.where("tenantId").equals(targetTenantId).delete(),
        db.surveys.where("tenantId").equals(targetTenantId).delete(),
        db.surveyResponses.where("tenantId").equals(targetTenantId).delete(),
        db.savedSearches.where("tenantId").equals(targetTenantId).delete(),
      ]);

      if (voters.length > 0) await db.voters.bulkPut(voters);
      if (booths.length > 0) await db.booths.bulkPut(booths);
      if (lists.length > 0) await db.lists.bulkPut(lists);
      if (workers.length > 0) await db.workers.bulkPut(workers);
      if (surveys.length > 0) await db.surveys.bulkPut(surveys);
      if (surveyResponses.length > 0)
        await db.surveyResponses.bulkPut(surveyResponses);
      if (savedSearches.length > 0)
        await db.savedSearches.bulkPut(savedSearches);
      if (parsed.tenantSettings) {
        await db.tenantSettings.put({
          ...(parsed.tenantSettings as unknown as TenantSettingsRecord),
          id: targetTenantId,
          tenantId: targetTenantId,
          updatedAt: new Date().toISOString(),
        });
      }
    }
  );

  return {
    voters: voters.length,
    booths: booths.length,
    lists: lists.length,
    workers: workers.length,
    surveys: surveys.length,
    surveyResponses: surveyResponses.length,
  };
}
