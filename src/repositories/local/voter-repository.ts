"use client";

import type {
  SavedSearchFilter,
  SyncOperation,
  SyncQueueItem,
  VoterRecord,
} from "@/domain/types";
import { voterInputSchema, type VoterInput } from "@/domain/schemas";
import { getLocalDb } from "@/lib/db/dexie";
import { matchesSmartQuery } from "@/lib/search/phonetic";
import { calculateVoterCompleteness, normalizeText } from "@/lib/utils";
import type {
  PaginatedResult,
  VoterQueryParams,
  VoterRepository,
} from "@/repositories/interfaces";

export interface DuplicateGroup {
  key: string;
  reason: "epic_match" | "booth_serial_match" | "name_relative_booth_match";
  voters: VoterRecord[];
}

async function enqueueVoterSync(
  tenantId: string,
  entityId: string,
  operation: SyncOperation,
  payload: unknown
): Promise<void> {
  const db = getLocalDb();
  const now = new Date().toISOString();
  const item: SyncQueueItem = {
    id: crypto.randomUUID(),
    tenantId,
    entityType: "voter",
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

export function matchesAdvancedCriteria(
  voter: VoterRecord,
  criteria: SavedSearchFilter["criteria"],
  freeText?: string
): boolean {
  if (
    criteria.boothNumber &&
    voter.boothNumber.toLowerCase() !== criteria.boothNumber.trim().toLowerCase()
  ) {
    return false;
  }
  if (
    criteria.village &&
    !voter.village.toLowerCase().includes(criteria.village.trim().toLowerCase())
  ) {
    return false;
  }
  if (
    criteria.pollingStation &&
    !voter.pollingStation
      .toLowerCase()
      .includes(criteria.pollingStation.trim().toLowerCase())
  ) {
    return false;
  }
  if (
    criteria.houseNumber &&
    !voter.houseNumber
      .toLowerCase()
      .includes(criteria.houseNumber.trim().toLowerCase())
  ) {
    return false;
  }
  if (
    criteria.partNumber &&
    voter.partNumber.toLowerCase() !== criteria.partNumber.trim().toLowerCase()
  ) {
    return false;
  }
  if (
    criteria.serialNumber &&
    voter.serialNumber.toLowerCase() !==
      criteria.serialNumber.trim().toLowerCase()
  ) {
    return false;
  }
  if (criteria.gender && voter.gender !== criteria.gender) {
    return false;
  }
  if (criteria.status && voter.status !== criteria.status) {
    return false;
  }
  if (
    typeof criteria.ageMin === "number" &&
    (typeof voter.age !== "number" || voter.age < criteria.ageMin)
  ) {
    return false;
  }
  if (
    typeof criteria.ageMax === "number" &&
    (typeof voter.age !== "number" || voter.age > criteria.ageMax)
  ) {
    return false;
  }
  if (
    typeof criteria.minCompleteness === "number" &&
    voter.completenessScore < criteria.minCompleteness
  ) {
    return false;
  }

  if (freeText?.trim()) {
    const matched = matchesSmartQuery(
      [
        voter.voterName,
        voter.relativeName,
        voter.epicId,
        voter.boothNumber,
        voter.village,
        voter.pollingStation,
        voter.houseNumber,
        voter.serialNumber,
        voter.mobileNumber,
      ],
      freeText
    );
    if (!matched) {
      return false;
    }
  }

  return true;
}

export class LocalVoterRepository implements VoterRepository {
  async listAllByTenant(tenantId: string): Promise<VoterRecord[]> {
    const db = getLocalDb();
    return db.voters.where("tenantId").equals(tenantId).toArray();
  }

  async queryVoters(
    params: VoterQueryParams
  ): Promise<PaginatedResult<VoterRecord>> {
    const db = getLocalDb();
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.max(1, Math.min(5000, params.pageSize ?? 25));

    let rows: VoterRecord[];
    if (params.boothNumber?.trim()) {
      rows = await db.voters
        .where("[tenantId+boothNumber]")
        .equals([params.tenantId, params.boothNumber.trim()])
        .toArray();
    } else if (params.status?.trim()) {
      rows = await db.voters
        .where("[tenantId+status]")
        .equals([params.tenantId, params.status.trim()])
        .toArray();
    } else {
      rows = await db.voters.where("tenantId").equals(params.tenantId).toArray();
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
      if (genderQ && v.gender !== genderQ) {
        return false;
      }
      if (statusQ && v.status !== statusQ) {
        return false;
      }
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
        if (!Number.isNaN(na) && !Number.isNaN(nb)) {
          return (na - nb) * factor;
        }
      }
      const va = String(a[sortBy] ?? "");
      const vb = String(b[sortBy] ?? "");
      return va.localeCompare(vb) * factor;
    });

    const total = filtered.length;
    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize);

    return { items, total, page, pageSize };
  }

  async queryAdvanced(
    tenantId: string,
    criteria: SavedSearchFilter["criteria"],
    freeText?: string
  ): Promise<VoterRecord[]> {
    const db = getLocalDb();
    let rows: VoterRecord[];
    if (criteria.boothNumber?.trim()) {
      rows = await db.voters
        .where("[tenantId+boothNumber]")
        .equals([tenantId, criteria.boothNumber.trim()])
        .toArray();
    } else if (criteria.status?.trim()) {
      rows = await db.voters
        .where("[tenantId+status]")
        .equals([tenantId, criteria.status.trim()])
        .toArray();
    } else {
      rows = await db.voters.where("tenantId").equals(tenantId).toArray();
    }

    return rows
      .filter((v) => matchesAdvancedCriteria(v, criteria, freeText))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getById(tenantId: string, voterId: string): Promise<VoterRecord | null> {
    const db = getLocalDb();
    const record = await db.voters.get(voterId);
    if (!record || record.tenantId !== tenantId) return null;
    return record;
  }

  async create(tenantId: string, input: VoterInput): Promise<VoterRecord> {
    const validated = voterInputSchema.parse(input);
    const db = getLocalDb();
    const now = new Date().toISOString();

    const record: VoterRecord = {
      id: crypto.randomUUID(),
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
    };

    await db.voters.put(record);
    await enqueueVoterSync(tenantId, record.id, "create", record);
    return record;
  }

  async update(
    tenantId: string,
    voterId: string,
    patch: Partial<VoterInput>
  ): Promise<VoterRecord> {
    const db = getLocalDb();
    const existing = await db.voters.get(voterId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Voter record not found for this tenant.");
    }

    const mergedInput: VoterInput = voterInputSchema.parse({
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
    const updated: VoterRecord = {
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
    };

    await db.voters.put(updated);
    await enqueueVoterSync(tenantId, updated.id, "update", updated);
    return updated;
  }

  async deleteMany(tenantId: string, voterIds: string[]): Promise<number> {
    if (voterIds.length === 0) return 0;
    const db = getLocalDb();
    const existing = await db.voters.bulkGet(voterIds);
    const ownedIds = existing
      .filter((v): v is VoterRecord => Boolean(v && v.tenantId === tenantId))
      .map((v) => v.id);

    if (ownedIds.length === 0) return 0;

    await db.voters.bulkDelete(ownedIds);
    await Promise.all(
      ownedIds.map((id) => enqueueVoterSync(tenantId, id, "delete", { id }))
    );
    return ownedIds.length;
  }

  async bulkCreate(
    tenantId: string,
    inputs: VoterInput[]
  ): Promise<{ inserted: VoterRecord[]; skipped: number }> {
    const db = getLocalDb();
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
      inserted.push({
        id: crypto.randomUUID(),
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
      });
    }

    if (inserted.length > 0) {
      await db.voters.bulkPut(inserted);
      await db.syncQueue.bulkPut(
        inserted.map((rec) => ({
          id: crypto.randomUUID(),
          tenantId,
          entityType: "voter" as const,
          entityId: rec.id,
          operation: "create" as const,
          payloadJson: JSON.stringify(rec),
          status: "pending" as const,
          retryCount: 0,
          createdAt: now,
          updatedAt: now,
        }))
      );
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
    const db = getLocalDb();
    const candidates = new Map<string, VoterRecord>();

    const normalizedEpic = candidate.epicId?.trim().toUpperCase();
    if (normalizedEpic) {
      const epicMatches = await db.voters
        .where("[tenantId+epicId]")
        .equals([tenantId, normalizedEpic])
        .toArray();
      for (const m of epicMatches) candidates.set(m.id, m);
    }

    if (candidate.boothNumber.trim() && candidate.serialNumber.trim()) {
      const serialMatches = await db.voters
        .where("[tenantId+boothNumber+serialNumber]")
        .equals([
          tenantId,
          candidate.boothNumber.trim(),
          candidate.serialNumber.trim(),
        ])
        .toArray();
      for (const m of serialMatches) candidates.set(m.id, m);
    }

    const normName = normalizeText(candidate.voterName);
    const normRelative = normalizeText(candidate.relativeName);
    if (normName && candidate.boothNumber.trim()) {
      const nameMatches = await db.voters
        .where("[tenantId+normalizedVoterName]")
        .equals([tenantId, normName])
        .toArray();
      for (const m of nameMatches) {
        if (
          m.boothNumber === candidate.boothNumber.trim() &&
          (!normRelative || m.normalizedRelativeName === normRelative)
        ) {
          candidates.set(m.id, m);
        }
      }
    }

    if (excludeVoterId) {
      candidates.delete(excludeVoterId);
    }

    return Array.from(candidates.values());
  }

  async findDuplicateGroups(tenantId: string): Promise<DuplicateGroup[]> {
    const db = getLocalDb();
    const voters = await db.voters.where("tenantId").equals(tenantId).toArray();
    const activeVoters = voters.filter((v) => v.status !== "archived");

    const epicBuckets = new Map<string, VoterRecord[]>();
    const serialBuckets = new Map<string, VoterRecord[]>();
    const identityBuckets = new Map<string, VoterRecord[]>();

    for (const v of activeVoters) {
      if (v.epicId?.trim()) {
        const key = v.epicId.trim().toUpperCase();
        const arr = epicBuckets.get(key) ?? [];
        arr.push(v);
        epicBuckets.set(key, arr);
      }
      if (v.boothNumber.trim() && v.serialNumber.trim()) {
        const key = `${v.boothNumber.trim()}::${v.serialNumber.trim()}`;
        const arr = serialBuckets.get(key) ?? [];
        arr.push(v);
        serialBuckets.set(key, arr);
      }
      const idKey = `${v.normalizedVoterName}::${v.normalizedRelativeName}::${v.boothNumber.trim()}`;
      const idArr = identityBuckets.get(idKey) ?? [];
      idArr.push(v);
      identityBuckets.set(idKey, idArr);
    }

    const groups: DuplicateGroup[] = [];
    const seenPairs = new Set<string>();

    const pushBuckets = (
      map: Map<string, VoterRecord[]>,
      reason: DuplicateGroup["reason"]
    ) => {
      for (const [key, list] of map.entries()) {
        if (list.length < 2) continue;
        const sig = list
          .map((x) => x.id)
          .sort()
          .join("|");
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

  async listSavedSearches(tenantId: string): Promise<SavedSearchFilter[]> {
    const db = getLocalDb();
    const rows = await db.savedSearches
      .where("tenantId")
      .equals(tenantId)
      .toArray();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
    const db = getLocalDb();
    const item: SavedSearchFilter = {
      id: crypto.randomUUID(),
      tenantId,
      name: trimmed,
      criteria,
      createdAt: new Date().toISOString(),
    };
    await db.savedSearches.put(item);
    return item;
  }

  async listHouseholdMembers(
    tenantId: string,
    boothNumber: string,
    houseNumber: string
  ): Promise<VoterRecord[]> {
    if (!houseNumber.trim()) return [];
    const db = getLocalDb();
    const targetHouse = normalizeText(houseNumber);
    const boothVoters = await db.voters
      .where("[tenantId+boothNumber]")
      .equals([tenantId, boothNumber.trim()])
      .toArray();
    return boothVoters
      .filter((v) => normalizeText(v.houseNumber) === targetHouse)
      .sort((a, b) =>
        a.serialNumber.localeCompare(b.serialNumber, undefined, { numeric: true })
      );
  }

  async deleteSavedSearch(tenantId: string, id: string): Promise<void> {
    const db = getLocalDb();
    const existing = await db.savedSearches.get(id);
    if (existing && existing.tenantId === tenantId) {
      await db.savedSearches.delete(id);
    }
  }
}

export const localVoterRepository = new LocalVoterRepository();
