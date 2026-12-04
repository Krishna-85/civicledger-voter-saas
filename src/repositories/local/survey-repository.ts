"use client";

import type {
  SurveyRecord,
  SurveyResponseRecord,
  SyncOperation,
  SyncQueueItem,
} from "@/domain/types";
import {
  surveyInputSchema,
  surveyResponseInputSchema,
  type SurveyInput,
  type SurveyResponseInput,
} from "@/domain/schemas";
import { getLocalDb } from "@/lib/db/dexie";
import type { SurveyRepository } from "@/repositories/interfaces";

async function enqueueSurveySync(
  tenantId: string,
  entityType: "survey" | "survey_response",
  entityId: string,
  operation: SyncOperation,
  payload: unknown
): Promise<void> {
  const db = getLocalDb();
  const now = new Date().toISOString();
  const item: SyncQueueItem = {
    id: crypto.randomUUID(),
    tenantId,
    entityType,
    entityId,
    operation,
    payloadJson: JSON.stringify(payload),
    status: "pending",
    retryCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await db.syncQueue.put(item);
}

export class LocalSurveyRepository implements SurveyRepository {
  async listByTenant(tenantId: string): Promise<SurveyRecord[]> {
    const db = getLocalDb();
    const rows = await db.surveys.where("tenantId").equals(tenantId).toArray();
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async create(tenantId: string, input: SurveyInput): Promise<SurveyRecord> {
    const validated = surveyInputSchema.parse(input);
    const db = getLocalDb();
    const now = new Date().toISOString();
    const record: SurveyRecord = {
      id: crypto.randomUUID(),
      tenantId,
      title: validated.title,
      description: validated.description || undefined,
      status: validated.status,
      questions: validated.questions,
      assignedWorkerIds: validated.assignedWorkerIds,
      createdAt: now,
      updatedAt: now,
    };
    await db.surveys.put(record);
    await enqueueSurveySync(tenantId, "survey", record.id, "create", record);
    return record;
  }

  async update(
    tenantId: string,
    surveyId: string,
    patch: Partial<SurveyInput>
  ): Promise<SurveyRecord> {
    const db = getLocalDb();
    const existing = await db.surveys.get(surveyId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Survey not found.");
    }

    const merged = surveyInputSchema.parse({
      title: patch.title ?? existing.title,
      description:
        patch.description !== undefined
          ? patch.description
          : existing.description,
      status: patch.status ?? existing.status,
      questions: patch.questions ?? existing.questions,
      assignedWorkerIds: patch.assignedWorkerIds ?? existing.assignedWorkerIds,
    });

    const updated: SurveyRecord = {
      ...existing,
      ...merged,
      description: merged.description || undefined,
      updatedAt: new Date().toISOString(),
    };
    await db.surveys.put(updated);
    await enqueueSurveySync(tenantId, "survey", updated.id, "update", updated);
    return updated;
  }

  async submitResponse(
    tenantId: string,
    input: SurveyResponseInput
  ): Promise<SurveyResponseRecord> {
    const validated = surveyResponseInputSchema.parse(input);
    const db = getLocalDb();
    const survey = await db.surveys.get(validated.surveyId);
    if (!survey || survey.tenantId !== tenantId) {
      throw new Error("Target survey not found for this tenant.");
    }
    if (survey.status === "archived") {
      throw new Error("Cannot submit responses to an archived survey.");
    }

    for (const q of survey.questions) {
      if (q.required && !validated.answers[q.id]?.trim()) {
        throw new Error(`Required question "${q.prompt}" must be answered.`);
      }
    }

    const record: SurveyResponseRecord = {
      id: crypto.randomUUID(),
      tenantId,
      surveyId: validated.surveyId,
      voterId: validated.voterId || undefined,
      workerId: validated.workerId || undefined,
      answers: validated.answers,
      submittedAt: new Date().toISOString(),
    };
    await db.surveyResponses.put(record);
    await enqueueSurveySync(
      tenantId,
      "survey_response",
      record.id,
      "create",
      record
    );
    return record;
  }

  async listResponses(
    tenantId: string,
    surveyId: string
  ): Promise<SurveyResponseRecord[]> {
    const db = getLocalDb();
    const rows = await db.surveyResponses
      .where("[tenantId+surveyId]")
      .equals([tenantId, surveyId])
      .toArray();
    return rows.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  async listAllResponsesByTenant(
    tenantId: string
  ): Promise<SurveyResponseRecord[]> {
    const db = getLocalDb();
    const rows = await db.surveyResponses
      .where("tenantId")
      .equals(tenantId)
      .toArray();
    return rows.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  async deleteSurvey(tenantId: string, surveyId: string): Promise<void> {
    const db = getLocalDb();
    const existing = await db.surveys.get(surveyId);
    if (!existing || existing.tenantId !== tenantId) return;
    await db.transaction("rw", db.surveys, db.surveyResponses, async () => {
      await db.surveys.delete(surveyId);
      await db.surveyResponses
        .where("[tenantId+surveyId]")
        .equals([tenantId, surveyId])
        .delete();
    });
    await enqueueSurveySync(tenantId, "survey", surveyId, "delete", {
      id: surveyId,
    });
  }
}

export const localSurveyRepository = new LocalSurveyRepository();
