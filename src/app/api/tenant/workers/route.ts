import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { workerInputSchema } from "@/domain/schemas";
import { requireRoleSession } from "@/lib/auth/server-session";
import { getFirebaseAdminAuth, getFirebaseAdminDb } from "@/lib/firebase/admin";
import type { WorkerRecord } from "@/domain/types";

const createWorkerBodySchema = workerInputSchema.extend({
  temporaryPassword: z.string().min(8).max(128).optional(),
});

const patchWorkerBodySchema = z.object({
  workerId: z.string().min(1),
  patch: workerInputSchema.partial().optional(),
  newPassword: z.string().min(8).max(128).optional(),
});

export async function GET(request: NextRequest) {
  const actor = await requireRoleSession(request, [
    "client_admin",
    "client_manager",
    "field_worker",
  ]);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json(
      { error: "Authorized active tenant member required." },
      { status: 403 }
    );
  }

  const adminDb = getFirebaseAdminDb();
  const snap = await adminDb
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("workers")
    .get();

  const workers = snap.docs
    .map((d) => {
      const w = d.data() as WorkerRecord;
      if (actor.role === "field_worker") {
        // Minimize teammate PII exposure for non-manager logins
        return {
          id: w.id,
          tenantId: w.tenantId,
          name: w.name,
          email: "",
          role: w.role,
          assignedArea: w.assignedArea,
          assignedBoothNumbers: w.assignedBoothNumbers,
          status: w.status,
          createdAt: w.createdAt,
          updatedAt: w.updatedAt,
        } satisfies WorkerRecord;
      }
      return w;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return NextResponse.json({ workers });
}

export async function POST(request: NextRequest) {
  const actor = await requireRoleSession(request, [
    "client_admin",
    "client_manager",
  ]);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json(
      { error: "Authorized active tenant manager required." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createWorkerBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const tenantId = actor.tenantId;
  const email = parsed.data.email.toLowerCase();

  try {
    const adminAuth = getFirebaseAdminAuth();
    const adminDb = getFirebaseAdminDb();
    const workersCol = adminDb
      .collection("tenants")
      .doc(tenantId)
      .collection("workers");

    const dup = await workersCol.where("email", "==", email).limit(1).get();
    if (!dup.empty) {
      return NextResponse.json(
        { error: "A team member with this email already exists." },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();
    const workerRef = workersCol.doc();
    const worker: WorkerRecord = {
      id: workerRef.id,
      tenantId,
      name: parsed.data.name,
      email,
      phone: parsed.data.phone || undefined,
      role: parsed.data.role,
      assignedArea: parsed.data.assignedArea,
      assignedBoothNumbers: parsed.data.assignedBoothNumbers,
      ...(parsed.data.permissions !== undefined
        ? { permissions: parsed.data.permissions }
        : {}),
      status: parsed.data.status,
      createdAt: now,
      updatedAt: now,
    };

    await workerRef.set(worker);

    if (parsed.data.temporaryPassword) {
      const userRecord = await adminAuth.createUser({
        email,
        password: parsed.data.temporaryPassword,
        displayName: worker.name,
        disabled: worker.status !== "active",
      });
      await adminAuth.setCustomUserClaims(userRecord.uid, {
        role: worker.role,
        tenantId,
        subscriptionStatus: "active",
        ...(worker.permissions !== undefined
          ? { permissions: worker.permissions }
          : {}),
      });
      await adminDb.collection("users").doc(userRecord.uid).set({
        id: userRecord.uid,
        email,
        displayName: worker.name,
        role: worker.role,
        tenantId,
        isActive: worker.status === "active",
        mustResetPassword: false,
        ...(worker.permissions !== undefined
          ? { permissions: worker.permissions }
          : {}),
        createdAt: now,
        updatedAt: now,
      });
    }

    return NextResponse.json({ worker });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to create worker.",
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const actor = await requireRoleSession(request, [
    "client_admin",
    "client_manager",
  ]);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchWorkerBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed" }, { status: 400 });
  }

  const tenantId = actor.tenantId;
  try {
    const adminAuth = getFirebaseAdminAuth();
    const adminDb = getFirebaseAdminDb();
    const workerRef = adminDb
      .collection("tenants")
      .doc(tenantId)
      .collection("workers")
      .doc(parsed.data.workerId);
    const snap = await workerRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Worker not found" }, { status: 404 });
    }

    const existing = snap.data() as WorkerRecord;
    const now = new Date().toISOString();
    const updated: WorkerRecord = {
      ...existing,
      ...(parsed.data.patch ?? {}),
      email: existing.email,
      updatedAt: now,
    };
    await workerRef.set(updated);

    const userSnap = await adminDb
      .collection("users")
      .where("tenantId", "==", tenantId)
      .where("email", "==", existing.email.toLowerCase())
      .limit(1)
      .get();

    if (!userSnap.empty) {
      const userDoc = userSnap.docs[0]!;
      await adminAuth.updateUser(userDoc.id, {
        displayName: updated.name,
        disabled: updated.status !== "active",
        ...(parsed.data.newPassword
          ? { password: parsed.data.newPassword }
          : {}),
      });
      await adminAuth.setCustomUserClaims(userDoc.id, {
        role: updated.role,
        tenantId,
        subscriptionStatus: "active",
        ...(updated.permissions !== undefined
          ? { permissions: updated.permissions }
          : {}),
      });
      await userDoc.ref.update({
        displayName: updated.name,
        role: updated.role,
        isActive: updated.status === "active",
        ...(updated.permissions !== undefined
          ? { permissions: updated.permissions }
          : {}),
        updatedAt: now,
      });
      if (updated.status !== "active" || Boolean(parsed.data.newPassword)) {
        await adminAuth.revokeRefreshTokens(userDoc.id).catch(() => undefined);
      }
    } else if (parsed.data.newPassword) {
      const created = await adminAuth.createUser({
        email: existing.email.toLowerCase(),
        password: parsed.data.newPassword,
        displayName: updated.name,
        disabled: updated.status !== "active",
      });
      await adminAuth.setCustomUserClaims(created.uid, {
        role: updated.role,
        tenantId,
        subscriptionStatus: "active",
        ...(updated.permissions !== undefined
          ? { permissions: updated.permissions }
          : {}),
      });
      await adminDb.collection("users").doc(created.uid).set({
        id: created.uid,
        email: existing.email.toLowerCase(),
        displayName: updated.name,
        role: updated.role,
        tenantId,
        isActive: updated.status === "active",
        mustResetPassword: false,
        ...(updated.permissions !== undefined
          ? { permissions: updated.permissions }
          : {}),
        createdAt: now,
        updatedAt: now,
      });
    }

    return NextResponse.json({ worker: updated });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to update worker.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const actor = await requireRoleSession(request, [
    "client_admin",
    "client_manager",
  ]);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const workerId = request.nextUrl.searchParams.get("workerId");
  if (!workerId) {
    return NextResponse.json({ error: "workerId required" }, { status: 400 });
  }

  const tenantId = actor.tenantId;
  try {
    const adminAuth = getFirebaseAdminAuth();
    const adminDb = getFirebaseAdminDb();
    const workerRef = adminDb
      .collection("tenants")
      .doc(tenantId)
      .collection("workers")
      .doc(workerId);
    const snap = await workerRef.get();
    if (!snap.exists) {
      return NextResponse.json({ ok: true });
    }
    const existing = snap.data() as WorkerRecord;
    await workerRef.delete();

    const userSnap = await adminDb
      .collection("users")
      .where("tenantId", "==", tenantId)
      .where("email", "==", existing.email.toLowerCase())
      .limit(1)
      .get();
    if (!userSnap.empty) {
      const userDoc = userSnap.docs[0]!;
      await userDoc.ref.delete();
      await adminAuth.deleteUser(userDoc.id).catch(() => undefined);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to delete worker.",
      },
      { status: 500 }
    );
  }
}
