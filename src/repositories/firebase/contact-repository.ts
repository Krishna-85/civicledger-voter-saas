"use client";

import type { ContactRecord } from "@/domain/types";
import { contactInputSchema, type ContactInput } from "@/domain/schemas";
import type { ContactRepository } from "@/repositories/interfaces";

export class FirebaseContactRepository implements ContactRepository {
  async listByTenant(_tenantId: string): Promise<ContactRecord[]> {
    void _tenantId;
    const res = await fetch("/api/tenant/contacts", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to load contacts.");
    }
    return data.contacts as ContactRecord[];
  }

  async create(
    _tenantId: string,
    input: ContactInput,
    _createdByUserId?: string
  ): Promise<ContactRecord> {
    void _tenantId;
    void _createdByUserId;
    const parsed = contactInputSchema.parse(input);
    const res = await fetch("/api/tenant/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to create contact.");
    }
    return data.contact as ContactRecord;
  }

  async update(
    _tenantId: string,
    contactId: string,
    patch: Partial<ContactInput>
  ): Promise<ContactRecord> {
    void _tenantId;
    const res = await fetch("/api/tenant/contacts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contactId, patch }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to update contact.");
    }
    return data.contact as ContactRecord;
  }

  async delete(_tenantId: string, contactId: string): Promise<void> {
    void _tenantId;
    const res = await fetch(
      `/api/tenant/contacts?contactId=${encodeURIComponent(contactId)}`,
      { method: "DELETE" }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || "Failed to delete contact.");
    }
  }

  async bulkCreate(
    _tenantId: string,
    inputs: ContactInput[],
    _createdByUserId?: string
  ): Promise<ContactRecord[]> {
    void _tenantId;
    void _createdByUserId;
    if (inputs.length === 0) return [];
    const parsedItems = inputs.map((i) => contactInputSchema.parse(i));
    const res = await fetch("/api/tenant/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: parsedItems }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to import contacts.");
    }
    return data.contacts as ContactRecord[];
  }
}

export const firebaseContactRepository = new FirebaseContactRepository();
