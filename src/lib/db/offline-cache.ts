"use client";

import type { ContactRecord, VoterRecord } from "@/domain/types";

export interface OfflineBoothPack {
  tenantId: string;
  boothNumber: string;
  savedAt: string;
  voters: VoterRecord[];
  contacts: ContactRecord[];
}

const STORAGE_PREFIX = "civicledger_offline_booth_";

export function saveOfflineBoothPack(pack: OfflineBoothPack): void {
  if (typeof window === "undefined") return;
  try {
    const key = `${STORAGE_PREFIX}${pack.tenantId}_${pack.boothNumber}`;
    window.localStorage.setItem(key, JSON.stringify(pack));
  } catch {
    throw new Error("Device storage full. Remove older cached booths first.");
  }
}

export function loadOfflineBoothPack(
  tenantId: string,
  boothNumber: string
): OfflineBoothPack | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(
      `${STORAGE_PREFIX}${tenantId}_${boothNumber}`
    );
    if (!raw) return null;
    return JSON.parse(raw) as OfflineBoothPack;
  } catch {
    return null;
  }
}

export function listOfflineBoothPacks(tenantId: string): OfflineBoothPack[] {
  if (typeof window === "undefined") return [];
  const prefix = `${STORAGE_PREFIX}${tenantId}_`;
  const packs: OfflineBoothPack[] = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const k = window.localStorage.key(i);
    if (!k || !k.startsWith(prefix)) continue;
    try {
      const raw = window.localStorage.getItem(k);
      if (raw) {
        packs.push(JSON.parse(raw) as OfflineBoothPack);
      }
    } catch {
      // Ignore corrupt cache entries
    }
  }
  return packs.sort((a, b) =>
    a.boothNumber.localeCompare(b.boothNumber, undefined, { numeric: true })
  );
}

export function removeOfflineBoothPack(
  tenantId: string,
  boothNumber: string
): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(`${STORAGE_PREFIX}${tenantId}_${boothNumber}`);
}
