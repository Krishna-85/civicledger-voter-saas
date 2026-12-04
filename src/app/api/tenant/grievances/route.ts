import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  grievanceInputSchema,
  grievanceStatusUpdateSchema,
} from "@/domain/schemas";
import type { GrievanceRecord } from "@/domain/types";
import {
  hasWorkerPermission,
  TENANT_MANAGER_ROLES,
  TENANT_OPERATOR_ROLES,
} from "@/lib/auth/rbac";
import { getFirebaseAdminDb } from "@/lib/firebase/admin";
import { requireRoleSession } from "@/lib/auth/server-session";

const patchGrievanceSchema = z.object({
  grievanceId: z.string().min(1),
  patch: grievanceStatusUpdateSchema,
});

export async function GET(request: NextRequest) {
  const actor = await requireRoleSession(request, TENANT_OPERATOR_ROLES);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  if (!hasWorkerPermission(actor, "grievances")) {
    return NextResponse.json({ error: "Feature not permitted" }, { status: 403 });
  }

  const snap = await getFirebaseAdminDb()
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("grievances")
    .get();

  const grievances = snap.docs
    .map((d) => d.data() as GrievanceRecord)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return NextResponse.json({ grievances });
}

export async function POST(request: NextRequest) {
  const actor = await requireRoleSession(request, TENANT_OPERATOR_ROLES);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  if (!hasWorkerPermission(actor, "grievances")) {
    return NextResponse.json({ error: "Feature not permitted" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = grievanceInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const ref = getFirebaseAdminDb()
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("grievances")
    .doc();
  const now = new Date().toISOString();
  const record: GrievanceRecord = {
    id: ref.id,
    tenantId: actor.tenantId,
    citizenName: parsed.data.citizenName,
    citizenPhone: parsed.data.citizenPhone || undefined,
    boothNumber: parsed.data.boothNumber,
    village: parsed.data.village,
    address: parsed.data.address || undefined,
    category: parsed.data.category,
    title: parsed.data.title,
    description: parsed.data.description,
    priority: parsed.data.priority,
    status: "logged",
    reportedByUserId: actor.userId,
    reportedByName: actor.displayName,
    createdAt: now,
    updatedAt: now,
  };
  await ref.set(record);
  return NextResponse.json({ grievance: record });
}

export async function PATCH(request: NextRequest) {
  const actor = await requireRoleSession(request, TENANT_OPERATOR_ROLES);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  if (!hasWorkerPermission(actor, "grievances")) {
    return NextResponse.json({ error: "Feature not permitted" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = patchGrievanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed" }, { status: 400 });
  }

  const ref = getFirebaseAdminDb()
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("grievances")
    .doc(parsed.data.grievanceId);
  const snap = await ref.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Grievance not found" }, { status: 404 });
  }

  const existing = snap.data() as GrievanceRecord;
  const now = new Date().toISOString();
  const updated: GrievanceRecord = {
    ...existing,
    status: parsed.data.patch.status,
    resolutionNotes:
      parsed.data.patch.resolutionNotes !== undefined
        ? parsed.data.patch.resolutionNotes || undefined
        : existing.resolutionNotes,
    resolvedAt:
      parsed.data.patch.status === "resolved"
        ? (existing.resolvedAt ?? now)
        : undefined,
    updatedAt: now,
  };

  await ref.set(updated);
  return NextResponse.json({ grievance: updated });
}

export async function DELETE(request: NextRequest) {
  const actor = await requireRoleSession(request, TENANT_MANAGER_ROLES);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Manager access required" }, { status: 403 });
  }
  const grievanceId = request.nextUrl.searchParams.get("grievanceId");
  if (!grievanceId) {
    return NextResponse.json({ error: "grievanceId required" }, { status: 400 });
  }
  await getFirebaseAdminDb()
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("grievances")
    .doc(grievanceId)
    .delete();
  return NextResponse.json({ ok: true });
}
