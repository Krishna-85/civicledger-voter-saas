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
import type { SavedSearchFilter, VoterRecord } from "@/domain/types";
import { voterInputSchema, type VoterInput } from "@/domain/schemas";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import { matchesSmartQuery } from "@/lib/search/phonetic";
import { calculateVoterCompleteness, normalizeText } from "@/lib/utils";
import type {
  PaginatedResult,
  VoterQueryParams,
  VoterRepository,
} from "@/repositories/interfaces";
import {
  matchesAdvancedCriteria,
  type DuplicateGroup,
} from "@/repositories/local/voter-repository";
import { stripUndefined } from "@/repositories/firebase/utils";

export class FirebaseVoterRepository implements VoterRepository {
  private votersCol(tenantId: string) {
    return collection(getFirebaseClientDb(), "tenants", tenantId, "voters");
  }

  private savedCol(tenantId: string) {
    return collection(
      getFirebaseClientDb(),
      "tenants",
      tenantId,
      "savedSearches"
    );
  }

  async listAllByTenant(tenantId: string): Promise<VoterRecord[]> {
    const snap = await getDocs(this.votersCol(tenantId));
    return snap.docs.map((d) => d.data() as VoterRecord);
  }

  async queryVoters(
    params: VoterQueryParams
  ): Promise<PaginatedResult<VoterRecord>> {
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.max(1, Math.min(5000, params.pageSize ?? 25));

    const col = this.votersCol(params.tenantId);
    let rows: VoterRecord[];
    if (params.boothNumber?.trim()) {
      const snap = await getDocs(
        query(col, where("boothNumber", "==", params.boothNumber.trim()))
      );
      rows = snap.docs.map((d) => d.data() as VoterRecord);
    } else if (params.status?.trim()) {
      const snap = await getDocs(
        query(col, where("status", "==", params.status.trim()))
      );
      rows = snap.docs.map((d) => d.data() as VoterRecord);
    } else {
      const snap = await getDocs(col);
      rows = snap.docs.map((d) => d.data() as VoterRecord);
    }

    const searchQ = params.search ? normalizeText(params.search) : "";
    const villageQ = params.village ? normalizeText(params.village) : "";
    const genderQ = params.gender?.trim() ?? "";
    const statusQ = params.status?.trim() ?? "";
    const outreachQ = params.outreachStatus?.trim() ?? "";

    const filtered = rows.filter((v) => {
      if (params.boothNumber?.trim() && v.boothNumber !== params.boothNumber.trim()) {
        return false;
      }
      if (villageQ && !normalizeText(v.village).includes(villageQ)) {
        return false;
      }
      if (genderQ && v.gender !== genderQ) return false;
      if (statusQ && v.status !== statusQ) return false;
      if (outreachQ && (v.outreachStatus ?? "pending") !== outreachQ) {
        return false;
      }
      if (searchQ) {
        const hit = matchesSmartQuery(
          [
            v.voterName,
            v.relativeName,
            v.epicId,
            v.boothNumber,
            v.village,
            v.serialNumber,
            v.houseNumber,
            v.mobileNumber,
            v.fieldNotes,
          ],
          searchQ
        );
        if (!hit) return false;
      }
      return true;
    });

    const sortBy = params.sortBy ?? "updatedAt";
    const sortDir = params.sortDir ?? "desc";
    const factor = sortDir === "asc" ? 1 : -1;

    filtered.sort((a, b) => {
      if (sortBy === "serialNumber") {
        const na = Number(a.serialNumber);
        const nb = Number(b.serialNumber);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return (na - nb) * factor;
      }
      return String(a[sortBy] ?? "").localeCompare(String(b[sortBy] ?? "")) * factor;
    });

    const total = filtered.length;
    const start = (page - 1) * pageSize;
    return {
      items: filtered.slice(start, start + pageSize),
      total,
      page,
      pageSize,
    };
  }

  async queryAdvanced(
    tenantId: string,
    criteria: SavedSearchFilter["criteria"],
    freeText?: string
  ): Promise<VoterRecord[]> {
    const rows = criteria.boothNumber?.trim()
      ? (
          await getDocs(
            query(
              this.votersCol(tenantId),
              where("boothNumber", "==", criteria.boothNumber.trim())
            )
          )
        ).docs.map((d) => d.data() as VoterRecord)
      : await this.listAllByTenant(tenantId);

    return rows
      .filter((v) => matchesAdvancedCriteria(v, criteria, freeText))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getById(tenantId: string, voterId: string): Promise<VoterRecord | null> {
    const snap = await getDoc(doc(this.votersCol(tenantId), voterId));
    return snap.exists() ? (snap.data() as VoterRecord) : null;
  }

  async create(tenantId: string, input: VoterInput): Promise<VoterRecord> {
    const validated = voterInputSchema.parse(input);
    const ref = doc(this.votersCol(tenantId));
    const now = new Date().toISOString();
    const record: VoterRecord = stripUndefined({
      id: ref.id,
      tenantId,
      voterName: validated.voterName,
      normalizedVoterName: normalizeText(validated.voterName),
      epicId: validated.epicId?.trim().toUpperCase() || undefined,
      relativeName: validated.relativeName,
      normalizedRelativeName: normalizeText(validated.relativeName),
      relationType: validated.relationType,
      age: validated.age,
      gender: validated.gender,
      state: validated.state,
      district: validated.district,
      constituency: validated.constituency,
      pollingStation: validated.pollingStation,
      boothNumber: validated.boothNumber,
      partNumber: validated.partNumber,
      serialNumber: validated.serialNumber,
      village: validated.village,
      houseNumber: validated.houseNumber,
      address: validated.address,
      mobileNumber: validated.mobileNumber?.trim() || undefined,
      dataSource: validated.dataSource,
      status: validated.status,
      outreachStatus: validated.outreachStatus,
      votedOnPollDay: validated.votedOnPollDay ?? false,
      votedAt: validated.votedOnPollDay ? now : undefined,
      assistanceRequested: validated.assistanceRequested ?? false,
      fieldNotes: validated.fieldNotes?.trim() || undefined,
      completenessScore: calculateVoterCompleteness(validated),
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(ref, record);
    return record;
  }

  async update(
    tenantId: string,
    voterId: string,
    patch: Partial<VoterInput>
  ): Promise<VoterRecord> {
    const ref = doc(this.votersCol(tenantId), voterId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error("Voter record not found for this tenant.");
    }
    const existing = snap.data() as VoterRecord;
    const mergedInput = voterInputSchema.parse({
      voterName: patch.voterName ?? existing.voterName,
      epicId: patch.epicId !== undefined ? patch.epicId : (existing.epicId ?? ""),
      relativeName: patch.relativeName ?? existing.relativeName,
      relationType: patch.relationType ?? existing.relationType,
      age: patch.age !== undefined ? patch.age : existing.age,
      gender: patch.gender ?? existing.gender,
      state: patch.state ?? existing.state,
      district: patch.district ?? existing.district,
      constituency: patch.constituency ?? existing.constituency,
      pollingStation: patch.pollingStation ?? existing.pollingStation,
      boothNumber: patch.boothNumber ?? existing.boothNumber,
      partNumber: patch.partNumber ?? existing.partNumber,
      serialNumber: patch.serialNumber ?? existing.serialNumber,
      village: patch.village ?? existing.village,
      houseNumber: patch.houseNumber ?? existing.houseNumber,
      address: patch.address ?? existing.address,
      mobileNumber:
        patch.mobileNumber !== undefined
          ? patch.mobileNumber
          : (existing.mobileNumber ?? ""),
      dataSource: patch.dataSource ?? existing.dataSource,
      status: patch.status ?? existing.status,
      outreachStatus:
        patch.outreachStatus ?? existing.outreachStatus ?? "pending",
      votedOnPollDay:
        patch.votedOnPollDay !== undefined
          ? patch.votedOnPollDay
          : (existing.votedOnPollDay ?? false),
      assistanceRequested:
        patch.assistanceRequested !== undefined
          ? patch.assistanceRequested
          : (existing.assistanceRequested ?? false),
      fieldNotes:
        patch.fieldNotes !== undefined
          ? patch.fieldNotes
          : (existing.fieldNotes ?? ""),
    });

    const now = new Date().toISOString();
    const nextVotedOnPollDay = mergedInput.votedOnPollDay ?? false;
    const updated: VoterRecord = stripUndefined({
      ...existing,
      ...mergedInput,
      normalizedVoterName: normalizeText(mergedInput.voterName),
      normalizedRelativeName: normalizeText(mergedInput.relativeName),
      epicId: mergedInput.epicId?.trim().toUpperCase() || undefined,
      mobileNumber: mergedInput.mobileNumber?.trim() || undefined,
      fieldNotes: mergedInput.fieldNotes?.trim() || undefined,
      votedOnPollDay: nextVotedOnPollDay,
      votedAt:
        nextVotedOnPollDay && !existing.votedOnPollDay
          ? now
          : nextVotedOnPollDay
            ? existing.votedAt
            : undefined,
      assistanceRequested: mergedInput.assistanceRequested ?? false,
      completenessScore: calculateVoterCompleteness(mergedInput),
      updatedAt: now,
    });
    await setDoc(ref, updated);
    return updated;
  }

  async deleteMany(tenantId: string, voterIds: string[]): Promise<number> {
    if (voterIds.length === 0) return 0;
    const db = getFirebaseClientDb();
    let count = 0;
    for (let i = 0; i < voterIds.length; i += 450) {
      const batch = writeBatch(db);
      const chunk = voterIds.slice(i, i + 450);
      for (const id of chunk) {
        batch.delete(doc(this.votersCol(tenantId), id));
        count += 1;
      }
      await batch.commit();
    }
    return count;
  }

  async bulkCreate(
    tenantId: string,
    inputs: VoterInput[]
  ): Promise<{ inserted: VoterRecord[]; skipped: number }> {
    const db = getFirebaseClientDb();
    const now = new Date().toISOString();
    const inserted: VoterRecord[] = [];
    let skipped = 0;

    for (const raw of inputs) {
      const parsed = voterInputSchema.safeParse(raw);
      if (!parsed.success) {
        skipped += 1;
        continue;
      }
      const v = parsed.data;
      const ref = doc(this.votersCol(tenantId));
      inserted.push(
        stripUndefined({
          id: ref.id,
          tenantId,
          voterName: v.voterName,
          normalizedVoterName: normalizeText(v.voterName),
          epicId: v.epicId?.trim().toUpperCase() || undefined,
          relativeName: v.relativeName,
          normalizedRelativeName: normalizeText(v.relativeName),
          relationType: v.relationType,
          age: v.age,
          gender: v.gender,
          state: v.state,
          district: v.district,
          constituency: v.constituency,
          pollingStation: v.pollingStation,
          boothNumber: v.boothNumber,
          partNumber: v.partNumber,
          serialNumber: v.serialNumber,
          village: v.village,
          houseNumber: v.houseNumber,
          address: v.address,
          mobileNumber: v.mobileNumber?.trim() || undefined,
          dataSource: v.dataSource,
          status: v.status,
          outreachStatus: v.outreachStatus,
          fieldNotes: v.fieldNotes?.trim() || undefined,
          completenessScore: calculateVoterCompleteness(v),
          createdAt: now,
          updatedAt: now,
        })
      );
    }

    for (let i = 0; i < inserted.length; i += 450) {
      const batch = writeBatch(db);
      for (const rec of inserted.slice(i, i + 450)) {
        batch.set(doc(this.votersCol(tenantId), rec.id), rec);
      }
      await batch.commit();
    }

    return { inserted, skipped };
  }

  async findPotentialDuplicates(
    tenantId: string,
    candidate: Pick<
      VoterInput,
      "epicId" | "voterName" | "relativeName" | "boothNumber" | "serialNumber"
    >,
    excludeVoterId?: string
  ): Promise<VoterRecord[]> {
    const candidates = new Map<string, VoterRecord>();
    const col = this.votersCol(tenantId);

    const normalizedEpic = candidate.epicId?.trim().toUpperCase();
    if (normalizedEpic) {
      const snap = await getDocs(query(col, where("epicId", "==", normalizedEpic)));
      for (const d of snap.docs) {
        const rec = d.data() as VoterRecord;
        candidates.set(rec.id, rec);
      }
    }

    if (candidate.boothNumber.trim()) {
      const boothSnap = await getDocs(
        query(col, where("boothNumber", "==", candidate.boothNumber.trim()))
      );
      const normName = normalizeText(candidate.voterName);
      const normRel = normalizeText(candidate.relativeName);
      for (const d of boothSnap.docs) {
        const rec = d.data() as VoterRecord;
        if (
          candidate.serialNumber.trim() &&
          rec.serialNumber === candidate.serialNumber.trim()
        ) {
          candidates.set(rec.id, rec);
        } else if (
          normName &&
          rec.normalizedVoterName === normName &&
          (!normRel || rec.normalizedRelativeName === normRel)
        ) {
          candidates.set(rec.id, rec);
        }
      }
    }

    if (excludeVoterId) candidates.delete(excludeVoterId);
    return Array.from(candidates.values());
  }

  async findDuplicateGroups(tenantId: string): Promise<DuplicateGroup[]> {
    const voters = await this.listAllByTenant(tenantId);
    const activeVoters = voters.filter((v) => v.status !== "archived");

    const epicBuckets = new Map<string, VoterRecord[]>();
    const serialBuckets = new Map<string, VoterRecord[]>();
    const identityBuckets = new Map<string, VoterRecord[]>();

    for (const v of activeVoters) {
      if (v.epicId?.trim()) {
        const key = v.epicId.trim().toUpperCase();
        epicBuckets.set(key, [...(epicBuckets.get(key) ?? []), v]);
      }
      if (v.boothNumber.trim() && v.serialNumber.trim()) {
        const key = `${v.boothNumber.trim()}::${v.serialNumber.trim()}`;
        serialBuckets.set(key, [...(serialBuckets.get(key) ?? []), v]);
      }
      const idKey = `${v.normalizedVoterName}::${v.normalizedRelativeName}::${v.boothNumber.trim()}`;
      identityBuckets.set(idKey, [...(identityBuckets.get(idKey) ?? []), v]);
    }

    const groups: DuplicateGroup[] = [];
    const seenPairs = new Set<string>();
    const pushBuckets = (
      map: Map<string, VoterRecord[]>,
      reason: DuplicateGroup["reason"]
    ) => {
      for (const [key, list] of map.entries()) {
        if (list.length < 2) continue;
        const sig = list.map((x) => x.id).sort().join("|");
        if (seenPairs.has(sig)) continue;
        seenPairs.add(sig);
        groups.push({ key, reason, voters: list });
      }
    };

    pushBuckets(epicBuckets, "epic_match");
    pushBuckets(serialBuckets, "booth_serial_match");
    pushBuckets(identityBuckets, "name_relative_booth_match");
    return groups;
  }

  async listHouseholdMembers(
    tenantId: string,
    boothNumber: string,
    houseNumber: string
  ): Promise<VoterRecord[]> {
    if (!houseNumber.trim()) return [];
    const targetHouse = normalizeText(houseNumber);
    const snap = await getDocs(
      query(
        this.votersCol(tenantId),
        where("boothNumber", "==", boothNumber.trim())
      )
    );
    return snap.docs
      .map((d) => d.data() as VoterRecord)
      .filter((v) => normalizeText(v.houseNumber) === targetHouse)
      .sort((a, b) =>
        a.serialNumber.localeCompare(b.serialNumber, undefined, { numeric: true })
      );
  }

  async listSavedSearches(tenantId: string): Promise<SavedSearchFilter[]> {
    const snap = await getDocs(this.savedCol(tenantId));
    return snap.docs
      .map((d) => d.data() as SavedSearchFilter)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async saveSearch(
    tenantId: string,
    name: string,
    criteria: SavedSearchFilter["criteria"]
  ): Promise<SavedSearchFilter> {
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      throw new Error("Preset name must be at least 2 characters.");
    }
    const ref = doc(this.savedCol(tenantId));
    const item: SavedSearchFilter = {
      id: ref.id,
      tenantId,
      name: trimmed,
      criteria: stripUndefined(criteria),
      createdAt: new Date().toISOString(),
    };
    await setDoc(ref, item);
    return item;
  }

  async deleteSavedSearch(tenantId: string, id: string): Promise<void> {
    await deleteDoc(doc(this.savedCol(tenantId), id));
  }
}

export const firebaseVoterRepository = new FirebaseVoterRepository();
