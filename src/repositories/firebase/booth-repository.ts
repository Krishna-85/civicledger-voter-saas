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
} from "firebase/firestore";
import type { BoothRecord, VoterListRecord } from "@/domain/types";
import {
  boothInputSchema,
  voterListInputSchema,
  type BoothInput,
  type VoterListInput,
} from "@/domain/schemas";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import type { BoothRepository } from "@/repositories/interfaces";
import { stripUndefined } from "@/repositories/firebase/utils";

export class FirebaseBoothRepository implements BoothRepository {
  private boothsCol(tenantId: string) {
    return collection(getFirebaseClientDb(), "tenants", tenantId, "booths");
  }

  private listsCol(tenantId: string) {
    return collection(getFirebaseClientDb(), "tenants", tenantId, "lists");
  }

  async listByTenant(tenantId: string): Promise<BoothRecord[]> {
    const snap = await getDocs(this.boothsCol(tenantId));
    return snap.docs
      .map((d) => d.data() as BoothRecord)
      .sort((a, b) =>
        a.boothNumber.localeCompare(b.boothNumber, undefined, { numeric: true })
      );
  }

  async getById(tenantId: string, boothId: string): Promise<BoothRecord | null> {
    const snap = await getDoc(doc(this.boothsCol(tenantId), boothId));
    return snap.exists() ? (snap.data() as BoothRecord) : null;
  }

  async create(tenantId: string, input: BoothInput): Promise<BoothRecord> {
    const validated = boothInputSchema.parse(input);
    const existing = await getDocs(
      query(
        this.boothsCol(tenantId),
        where("boothNumber", "==", validated.boothNumber)
      )
    );
    if (!existing.empty) {
      throw new Error(
        `Booth ${validated.boothNumber} already exists in this workspace.`
      );
    }
    const ref = doc(this.boothsCol(tenantId));
    const now = new Date().toISOString();
    const record: BoothRecord = stripUndefined({
      id: ref.id,
      tenantId,
      ...validated,
      mapsUrl: validated.mapsUrl?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(ref, record);
    return record;
  }

  async update(
    tenantId: string,
    boothId: string,
    patch: Partial<BoothInput>
  ): Promise<BoothRecord> {
    const ref = doc(this.boothsCol(tenantId), boothId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error("Booth record not found.");
    }
    const existing = snap.data() as BoothRecord;
    const merged = boothInputSchema.parse({
      boothNumber: patch.boothNumber ?? existing.boothNumber,
      boothName: patch.boothName ?? existing.boothName,
      pollingStationName:
        patch.pollingStationName ?? existing.pollingStationName,
      pollingStationAddress:
        patch.pollingStationAddress ?? existing.pollingStationAddress,
      village: patch.village ?? existing.village,
      partNumber: patch.partNumber ?? existing.partNumber,
      mapsUrl:
        patch.mapsUrl !== undefined ? patch.mapsUrl : (existing.mapsUrl ?? ""),
      assignedWorkerIds: patch.assignedWorkerIds ?? existing.assignedWorkerIds,
      blaName:
        patch.blaName !== undefined ? patch.blaName : (existing.blaName ?? ""),
      blaPhone:
        patch.blaPhone !== undefined ? patch.blaPhone : (existing.blaPhone ?? ""),
      hasRamp: patch.hasRamp !== undefined ? patch.hasRamp : existing.hasRamp,
      hasDrinkingWater:
        patch.hasDrinkingWater !== undefined
          ? patch.hasDrinkingWater
          : existing.hasDrinkingWater,
      hasShade: patch.hasShade !== undefined ? patch.hasShade : existing.hasShade,
      hasElectricity:
        patch.hasElectricity !== undefined
          ? patch.hasElectricity
          : existing.hasElectricity,
      kitReady: patch.kitReady !== undefined ? patch.kitReady : existing.kitReady,
    });

    if (merged.boothNumber !== existing.boothNumber) {
      const dup = await getDocs(
        query(
          this.boothsCol(tenantId),
          where("boothNumber", "==", merged.boothNumber)
        )
      );
      if (dup.docs.some((d) => d.id !== existing.id)) {
        throw new Error(
          `Booth ${merged.boothNumber} already exists in this workspace.`
        );
      }
    }

    const updated: BoothRecord = {
      ...existing,
      ...merged,
      updatedAt: new Date().toISOString(),
    };
    await setDoc(ref, updated);
    return updated;
  }

  async delete(tenantId: string, boothId: string): Promise<void> {
    await deleteDoc(doc(this.boothsCol(tenantId), boothId));
  }

  async listVoterLists(tenantId: string): Promise<VoterListRecord[]> {
    const snap = await getDocs(this.listsCol(tenantId));
    return snap.docs
      .map((d) => d.data() as VoterListRecord)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async createVoterList(
    tenantId: string,
    input: VoterListInput
  ): Promise<VoterListRecord> {
    const validated = voterListInputSchema.parse(input);
    const ref = doc(this.listsCol(tenantId));
    const now = new Date().toISOString();
    const record: VoterListRecord = stripUndefined({
      id: ref.id,
      tenantId,
      name: validated.name,
      description: validated.description || undefined,
      voterIds: [],
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(ref, record);
    return record;
  }

  async updateVoterListMembers(
    tenantId: string,
    listId: string,
    voterIds: string[]
  ): Promise<VoterListRecord> {
    const ref = doc(this.listsCol(tenantId), listId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error("Voter list not found.");
    const existing = snap.data() as VoterListRecord;
    const updated: VoterListRecord = {
      ...existing,
      voterIds: Array.from(new Set(voterIds)),
      updatedAt: new Date().toISOString(),
    };
    await setDoc(ref, stripUndefined(updated));
    return updated;
  }

  async renameVoterList(
    tenantId: string,
    listId: string,
    name: string,
    description?: string
  ): Promise<VoterListRecord> {
    const validated = voterListInputSchema.parse({ name, description });
    const ref = doc(this.listsCol(tenantId), listId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error("Voter list not found.");
    const existing = snap.data() as VoterListRecord;
    const updated: VoterListRecord = stripUndefined({
      ...existing,
      name: validated.name,
      description: validated.description || undefined,
      updatedAt: new Date().toISOString(),
    });
    await setDoc(ref, updated);
    return updated;
  }

  async deleteVoterList(tenantId: string, listId: string): Promise<void> {
    await deleteDoc(doc(this.listsCol(tenantId), listId));
  }
}

export const firebaseBoothRepository = new FirebaseBoothRepository();
