"use client";

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import type { SurveyRecord, SurveyResponseRecord } from "@/domain/types";
import {
  surveyInputSchema,
  surveyResponseInputSchema,
  type SurveyInput,
  type SurveyResponseInput,
} from "@/domain/schemas";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import type { SurveyRepository } from "@/repositories/interfaces";
import { stripUndefined } from "@/repositories/firebase/utils";

export class FirebaseSurveyRepository implements SurveyRepository {
  private surveysCol(tenantId: string) {
    return collection(getFirebaseClientDb(), "tenants", tenantId, "surveys");
  }

  private responsesCol(tenantId: string) {
    return collection(
      getFirebaseClientDb(),
      "tenants",
      tenantId,
      "surveyResponses"
    );
  }

  async listByTenant(tenantId: string): Promise<SurveyRecord[]> {
    const snap = await getDocs(this.surveysCol(tenantId));
    return snap.docs
      .map((d) => d.data() as SurveyRecord)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async create(tenantId: string, input: SurveyInput): Promise<SurveyRecord> {
    const validated = surveyInputSchema.parse(input);
    const ref = doc(this.surveysCol(tenantId));
    const now = new Date().toISOString();
    const record: SurveyRecord = stripUndefined({
      id: ref.id,
      tenantId,
      title: validated.title,
      description: validated.description || undefined,
      status: validated.status,
      questions: validated.questions.map((q) => stripUndefined(q)),
      assignedWorkerIds: validated.assignedWorkerIds,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(ref, record);
    return record;
  }

  async update(
    tenantId: string,
    surveyId: string,
    patch: Partial<SurveyInput>
  ): Promise<SurveyRecord> {
    const ref = doc(this.surveysCol(tenantId), surveyId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error("Survey not found.");
    const existing = snap.data() as SurveyRecord;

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

    const updated: SurveyRecord = stripUndefined({
      ...existing,
      ...merged,
      description: merged.description || undefined,
      questions: merged.questions.map((q) => stripUndefined(q)),
      updatedAt: new Date().toISOString(),
    });
    await setDoc(ref, updated);
    return updated;
  }

  async submitResponse(
    tenantId: string,
    input: SurveyResponseInput
  ): Promise<SurveyResponseRecord> {
    const validated = surveyResponseInputSchema.parse(input);
    const surveySnap = await getDoc(
      doc(this.surveysCol(tenantId), validated.surveyId)
    );
    if (!surveySnap.exists()) {
      throw new Error("Target survey not found for this tenant.");
    }
    const survey = surveySnap.data() as SurveyRecord;
    if (survey.status === "archived") {
      throw new Error("Cannot submit responses to an archived survey.");
    }
    for (const q of survey.questions) {
      if (q.required && !validated.answers[q.id]?.trim()) {
        throw new Error(`Required question "${q.prompt}" must be answered.`);
      }
    }

    const ref = doc(this.responsesCol(tenantId));
    const record: SurveyResponseRecord = stripUndefined({
      id: ref.id,
      tenantId,
      surveyId: validated.surveyId,
      voterId: validated.voterId || undefined,
      workerId: validated.workerId || undefined,
      answers: validated.answers,
      submittedAt: new Date().toISOString(),
    });
    await setDoc(ref, record);
    return record;
  }

  async listResponses(
    tenantId: string,
    surveyId: string
  ): Promise<SurveyResponseRecord[]> {
    const snap = await getDocs(
      query(this.responsesCol(tenantId), where("surveyId", "==", surveyId))
    );
    return snap.docs
      .map((d) => d.data() as SurveyResponseRecord)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  async listAllResponsesByTenant(
    tenantId: string
  ): Promise<SurveyResponseRecord[]> {
    const snap = await getDocs(this.responsesCol(tenantId));
    return snap.docs
      .map((d) => d.data() as SurveyResponseRecord)
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
  }

  async deleteSurvey(tenantId: string, surveyId: string): Promise<void> {
    const db = getFirebaseClientDb();
    await deleteDoc(doc(this.surveysCol(tenantId), surveyId));
    const respSnap = await getDocs(
      query(this.responsesCol(tenantId), where("surveyId", "==", surveyId))
    );
    if (!respSnap.empty) {
      const batch = writeBatch(db);
      for (const d of respSnap.docs) batch.delete(d.ref);
      await batch.commit();
    }
  }
}

export const firebaseSurveyRepository = new FirebaseSurveyRepository();
