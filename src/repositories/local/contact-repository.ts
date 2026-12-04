"use client";

import type { ContactRecord } from "@/domain/types";
import { contactInputSchema, type ContactInput } from "@/domain/schemas";
import { getLocalDb } from "@/lib/db/dexie";
import { normalizeText } from "@/lib/utils";
import type { ContactRepository } from "@/repositories/interfaces";

export class LocalContactRepository implements ContactRepository {
  async listByTenant(tenantId: string): Promise<ContactRecord[]> {
    const db = getLocalDb();
    const list = await db.contacts
      .where("tenantId")
      .equals(tenantId)
      .toArray();
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async create(
    tenantId: string,
    input: ContactInput,
    createdByUserId?: string
  ): Promise<ContactRecord> {
    const parsed = contactInputSchema.parse(input);
    const db = getLocalDb();
    const now = new Date().toISOString();
    const record: ContactRecord = {
      id: crypto.randomUUID(),
      tenantId,
      fullName: parsed.fullName,
      normalizedName: normalizeText(parsed.fullName),
      phone: parsed.phone,
      whatsappNumber: parsed.whatsappNumber?.trim() || parsed.phone,
      address: parsed.address,
      village: parsed.village,
      boothNumber: parsed.boothNumber,
      category: parsed.category,
      notes: parsed.notes ?? "",
      createdByUserId,
      createdAt: now,
      updatedAt: now,
    };
    await db.contacts.add(record);
    return record;
  }

  async update(
    tenantId: string,
    contactId: string,
    patch: Partial<ContactInput>
  ): Promise<ContactRecord> {
    const db = getLocalDb();
    const existing = await db.contacts.get(contactId);
    if (!existing || existing.tenantId !== tenantId) {
      throw new Error("Contact record not found in this workspace.");
    }
    const merged = contactInputSchema.parse({
      fullName: patch.fullName ?? existing.fullName,
      phone: patch.phone ?? existing.phone,
      whatsappNumber: patch.whatsappNumber ?? existing.whatsappNumber ?? "",
      address: patch.address ?? existing.address,
      village: patch.village ?? existing.village,
      boothNumber: patch.boothNumber ?? existing.boothNumber,
      category: patch.category ?? existing.category,
      notes: patch.notes ?? existing.notes ?? "",
    });
    const updated: ContactRecord = {
      ...existing,
      ...merged,
      normalizedName: normalizeText(merged.fullName),
      whatsappNumber: merged.whatsappNumber?.trim() || merged.phone,
      notes: merged.notes ?? "",
      updatedAt: new Date().toISOString(),
    };
    await db.contacts.put(updated);
    return updated;
  }

  async delete(tenantId: string, contactId: string): Promise<void> {
    const db = getLocalDb();
    const existing = await db.contacts.get(contactId);
    if (!existing || existing.tenantId !== tenantId) return;
    await db.contacts.delete(contactId);
  }

  async bulkCreate(
    tenantId: string,
    inputs: ContactInput[],
    createdByUserId?: string
  ): Promise<ContactRecord[]> {
    const db = getLocalDb();
    const now = new Date().toISOString();
    const records: ContactRecord[] = inputs.map((raw) => {
      const parsed = contactInputSchema.parse(raw);
      return {
        id: crypto.randomUUID(),
        tenantId,
        fullName: parsed.fullName,
        normalizedName: normalizeText(parsed.fullName),
        phone: parsed.phone,
        whatsappNumber: parsed.whatsappNumber?.trim() || parsed.phone,
        address: parsed.address,
        village: parsed.village,
        boothNumber: parsed.boothNumber,
        category: parsed.category,
        notes: parsed.notes ?? "",
        createdByUserId,
        createdAt: now,
        updatedAt: now,
      };
    });
    if (records.length > 0) {
      await db.contacts.bulkAdd(records);
    }
    return records;
  }
}

export const localContactRepository = new LocalContactRepository();
