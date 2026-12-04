import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { ContactRecord } from "@/domain/types";
import { contactInputSchema } from "@/domain/schemas";
import { canDeleteVoters, canEditVoters, hasWorkerPermission } from "@/lib/auth/rbac";
import { requireRoleSession } from "@/lib/auth/server-session";
import { getFirebaseAdminDb } from "@/lib/firebase/admin";
import { normalizeText } from "@/lib/utils";
import { stripUndefined } from "@/repositories/firebase/utils";

const TENANT_ROLES = ["client_admin", "client_manager", "field_worker"] as const;

const createBodySchema = z.union([
  contactInputSchema,
  z.object({
    items: z.array(contactInputSchema).min(1).max(500),
  }),
]);

const patchBodySchema = z.object({
  contactId: z.string().min(1),
  patch: contactInputSchema.partial(),
});

export async function GET(request: NextRequest) {
  const actor = await requireRoleSession(request, [...TENANT_ROLES]);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json(
      { error: "Authorized active tenant member required." },
      { status: 403 }
    );
  }
  if (!hasWorkerPermission(actor, "view_contacts")) {
    return NextResponse.json({ error: "Contacts permission required." }, { status: 403 });
  }

  try {
    const adminDb = getFirebaseAdminDb();
    const snap = await adminDb
      .collection("tenants")
      .doc(actor.tenantId)
      .collection("contacts")
      .get();
    const contacts = snap.docs
      .map((d) => d.data() as ContactRecord)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return NextResponse.json({ contacts });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to load contacts.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const actor = await requireRoleSession(request, [...TENANT_ROLES]);
  if (
    !actor ||
    !actor.tenantId ||
    actor.subscriptionStatus !== "active" ||
    !canEditVoters(actor.role) ||
    !hasWorkerPermission(actor, "view_contacts")
  ) {
    return NextResponse.json(
      { error: "Not authorized to add contacts." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Contact validation failed.",
      },
      { status: 400 }
    );
  }

  const adminDb = getFirebaseAdminDb();
  const col = adminDb
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("contacts");
  const now = new Date().toISOString();

  if ("items" in parsed.data) {
    const created: ContactRecord[] = [];
    for (let i = 0; i < parsed.data.items.length; i += 400) {
      const slice = parsed.data.items.slice(i, i + 400);
      const batch = adminDb.batch();
      for (const item of slice) {
        const ref = col.doc();
        const record: ContactRecord = {
          id: ref.id,
          tenantId: actor.tenantId,
          fullName: item.fullName,
          normalizedName: normalizeText(item.fullName),
          phone: item.phone,
          whatsappNumber: item.whatsappNumber?.trim() || item.phone,
          address: item.address,
          village: item.village,
          boothNumber: item.boothNumber,
          category: item.category,
          notes: item.notes ?? "",
          createdByUserId: actor.userId,
          createdAt: now,
          updatedAt: now,
        };
        batch.set(ref, stripUndefined(record));
        created.push(record);
      }
      await batch.commit();
    }
    return NextResponse.json({ contacts: created });
  }

  const item = parsed.data;
  const ref = col.doc();
  const record: ContactRecord = {
    id: ref.id,
    tenantId: actor.tenantId,
    fullName: item.fullName,
    normalizedName: normalizeText(item.fullName),
    phone: item.phone,
    whatsappNumber: item.whatsappNumber?.trim() || item.phone,
    address: item.address,
    village: item.village,
    boothNumber: item.boothNumber,
    category: item.category,
    notes: item.notes ?? "",
    createdByUserId: actor.userId,
    createdAt: now,
    updatedAt: now,
  };
  await ref.set(stripUndefined(record));
  return NextResponse.json({ contact: record });
}

export async function PATCH(request: NextRequest) {
  const actor = await requireRoleSession(request, [...TENANT_ROLES]);
  if (
    !actor ||
    !actor.tenantId ||
    actor.subscriptionStatus !== "active" ||
    !canEditVoters(actor.role) ||
    !hasWorkerPermission(actor, "view_contacts")
  ) {
    return NextResponse.json(
      { error: "Not authorized to update contacts." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid contact update payload." },
      { status: 400 }
    );
  }

  const adminDb = getFirebaseAdminDb();
  const ref = adminDb
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("contacts")
    .doc(parsed.data.contactId);
  const snap = await ref.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Contact not found." }, { status: 404 });
  }

  const existing = snap.data() as ContactRecord;
  const patch = parsed.data.patch;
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
  await ref.set(stripUndefined(updated));
  return NextResponse.json({ contact: updated });
}

export async function DELETE(request: NextRequest) {
  const actor = await requireRoleSession(request, [...TENANT_ROLES]);
  if (
    !actor ||
    !actor.tenantId ||
    actor.subscriptionStatus !== "active" ||
    !canDeleteVoters(actor.role)
  ) {
    return NextResponse.json(
      { error: "Only Client Admin or Manager can delete contacts." },
      { status: 403 }
    );
  }

  const contactId = request.nextUrl.searchParams.get("contactId");
  if (!contactId) {
    return NextResponse.json({ error: "contactId required" }, { status: 400 });
  }

  const adminDb = getFirebaseAdminDb();
  await adminDb
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("contacts")
    .doc(contactId)
    .delete();
  return NextResponse.json({ ok: true });
}
