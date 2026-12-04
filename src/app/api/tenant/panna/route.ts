import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { pannaAssignmentInputSchema } from "@/domain/schemas";
import type { PannaAssignmentRecord } from "@/domain/types";
import { hasWorkerPermission, TENANT_MANAGER_ROLES, TENANT_OPERATOR_ROLES } from "@/lib/auth/rbac";
import { getFirebaseAdminDb } from "@/lib/firebase/admin";
import { requireRoleSession } from "@/lib/auth/server-session";

const toggleHouseVisitSchema = z.object({
  assignmentId: z.string().min(1),
  houseKey: z.string().min(1).max(160),
  visited: z.boolean(),
});

export async function GET(request: NextRequest) {
  const actor = await requireRoleSession(request, TENANT_OPERATOR_ROLES);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  if (!hasWorkerPermission(actor, "panna_doorstep")) {
    return NextResponse.json({ error: "Feature not permitted" }, { status: 403 });
  }

  const adminDb = getFirebaseAdminDb();
  const snap = await adminDb
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("pannaAssignments")
    .get();

  let assignments = snap.docs
    .map((d) => d.data() as PannaAssignmentRecord)
    .sort((a, b) => a.boothNumber.localeCompare(b.boothNumber, undefined, { numeric: true }) || a.serialFrom - b.serialFrom);

  if (actor.role === "field_worker") {
    assignments = assignments.filter(
      (a) => a.assignedWorkerEmail.toLowerCase() === actor.email.toLowerCase()
    );
  }

  return NextResponse.json({ assignments });
}

export async function POST(request: NextRequest) {
  const actor = await requireRoleSession(request, TENANT_MANAGER_ROLES);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Manager access required" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const itemsRaw = Array.isArray((body as { assignments?: unknown[] })?.assignments)
    ? (body as { assignments: unknown[] }).assignments
    : [body];

  const adminDb = getFirebaseAdminDb();
  const col = adminDb
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("pannaAssignments");

  const created: PannaAssignmentRecord[] = [];
  const batch = adminDb.batch();
  const now = new Date().toISOString();

  for (const item of itemsRaw) {
    const parsed = pannaAssignmentInputSchema.safeParse(item);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", issues: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const ref = col.doc();
    const record: PannaAssignmentRecord = {
      id: ref.id,
      tenantId: actor.tenantId,
      boothNumber: parsed.data.boothNumber,
      pannaName: parsed.data.pannaName,
      serialFrom: parsed.data.serialFrom,
      serialTo: parsed.data.serialTo,
      assignedWorkerId: parsed.data.assignedWorkerId,
      assignedWorkerName: parsed.data.assignedWorkerName,
      assignedWorkerEmail: parsed.data.assignedWorkerEmail.toLowerCase(),
      visitedHouseKeys: [],
      createdAt: now,
      updatedAt: now,
    };
    batch.set(ref, record);
    created.push(record);
  }

  await batch.commit();
  return NextResponse.json({
    assignments: created,
    assignment: created[0],
  });
}

export async function PATCH(request: NextRequest) {
  const actor = await requireRoleSession(request, TENANT_OPERATOR_ROLES);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  if (!hasWorkerPermission(actor, "panna_doorstep")) {
    return NextResponse.json({ error: "Feature not permitted" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = toggleHouseVisitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed" }, { status: 400 });
  }

  const ref = getFirebaseAdminDb()
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("pannaAssignments")
    .doc(parsed.data.assignmentId);
  const snap = await ref.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Assignment not found" }, { status: 404 });
  }

  const existing = snap.data() as PannaAssignmentRecord;
  if (
    actor.role === "field_worker" &&
    existing.assignedWorkerEmail.toLowerCase() !== actor.email.toLowerCase()
  ) {
    return NextResponse.json(
      { error: "You can only update Panna batches assigned to you." },
      { status: 403 }
    );
  }

  const set = new Set(existing.visitedHouseKeys ?? []);
  if (parsed.data.visited) {
    set.add(parsed.data.houseKey);
  } else {
    set.delete(parsed.data.houseKey);
  }

  const updated: PannaAssignmentRecord = {
    ...existing,
    visitedHouseKeys: Array.from(set),
    updatedAt: new Date().toISOString(),
  };
  await ref.set(updated);
  return NextResponse.json({ assignment: updated });
}

export async function DELETE(request: NextRequest) {
  const actor = await requireRoleSession(request, TENANT_MANAGER_ROLES);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Manager access required" }, { status: 403 });
  }
  const assignmentId = request.nextUrl.searchParams.get("assignmentId");
  if (!assignmentId) {
    return NextResponse.json({ error: "assignmentId required" }, { status: 400 });
  }
  await getFirebaseAdminDb()
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("pannaAssignments")
    .doc(assignmentId)
    .delete();
  return NextResponse.json({ ok: true });
}
