import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { WorkerTaskRecord } from "@/domain/types";
import {
  workerTaskInputSchema,
  workerTaskStatusUpdateSchema,
} from "@/domain/schemas";
import { canManageWorkers } from "@/lib/auth/rbac";
import { requireRoleSession } from "@/lib/auth/server-session";
import { getFirebaseAdminDb } from "@/lib/firebase/admin";
import { stripUndefined } from "@/repositories/firebase/utils";

const TENANT_ROLES = ["client_admin", "client_manager", "field_worker"] as const;

const patchBodySchema = z.object({
  taskId: z.string().min(1),
  patch: workerTaskInputSchema.partial().optional(),
  workerUpdate: workerTaskStatusUpdateSchema.optional(),
});

export async function GET(request: NextRequest) {
  const actor = await requireRoleSession(request, [...TENANT_ROLES]);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json(
      { error: "Authorized active tenant member required." },
      { status: 403 }
    );
  }

  try {
    const adminDb = getFirebaseAdminDb();
    const snap = await adminDb
      .collection("tenants")
      .doc(actor.tenantId)
      .collection("tasks")
      .get();

    let tasks = snap.docs
      .map((d) => d.data() as WorkerTaskRecord)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    // Strict worker isolation: field_worker sees only tasks assigned to their email
    if (actor.role === "field_worker") {
      const myEmail = actor.email.toLowerCase();
      tasks = tasks.filter(
        (t) => t.assignedWorkerEmail.toLowerCase() === myEmail
      );
    }

    return NextResponse.json({ tasks });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to load tasks.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const actor = await requireRoleSession(request, [
    "client_admin",
    "client_manager",
  ]);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json(
      { error: "Only Client Admin or Manager can assign tasks." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = workerTaskInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Task validation failed." },
      { status: 400 }
    );
  }

  const adminDb = getFirebaseAdminDb();
  const col = adminDb
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("tasks");
  const ref = col.doc();
  const now = new Date().toISOString();

  const record: WorkerTaskRecord = {
    id: ref.id,
    tenantId: actor.tenantId,
    title: parsed.data.title,
    description: parsed.data.description ?? "",
    taskType: parsed.data.taskType,
    priority: parsed.data.priority,
    status: parsed.data.status,
    assignedWorkerId: parsed.data.assignedWorkerId,
    assignedWorkerName: parsed.data.assignedWorkerName,
    assignedWorkerEmail: parsed.data.assignedWorkerEmail.toLowerCase(),
    assignedBoothNumber: parsed.data.assignedBoothNumber ?? "",
    targetCount: parsed.data.targetCount,
    completedCount: parsed.data.completedCount ?? 0,
    dueDate: parsed.data.dueDate ?? "",
    workerNotes: parsed.data.workerNotes ?? "",
    createdByUserId: actor.userId,
    createdByName: actor.displayName,
    createdAt: now,
    updatedAt: now,
    completedAt: parsed.data.status === "completed" ? now : undefined,
  };

  await ref.set(stripUndefined(record));
  return NextResponse.json({ task: record });
}

export async function PATCH(request: NextRequest) {
  const actor = await requireRoleSession(request, [...TENANT_ROLES]);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid task update." }, { status: 400 });
  }

  const adminDb = getFirebaseAdminDb();
  const ref = adminDb
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("tasks")
    .doc(parsed.data.taskId);
  const snap = await ref.get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Task not found." }, { status: 404 });
  }

  const existing = snap.data() as WorkerTaskRecord;
  const now = new Date().toISOString();

  if (!canManageWorkers(actor.role)) {
    // Field worker: verify ownership and restrict to progress/status/notes only
    if (existing.assignedWorkerEmail.toLowerCase() !== actor.email.toLowerCase()) {
      return NextResponse.json(
        { error: "You can only update tasks assigned to you." },
        { status: 403 }
      );
    }
    const upd = parsed.data.workerUpdate ?? {};
    const nextStatus = upd.status ?? existing.status;
    const updated: WorkerTaskRecord = {
      ...existing,
      status: nextStatus,
      completedCount:
        upd.completedCount !== undefined
          ? upd.completedCount
          : nextStatus === "completed" && existing.targetCount
            ? existing.targetCount
            : existing.completedCount,
      workerNotes:
        upd.workerNotes !== undefined ? upd.workerNotes : existing.workerNotes,
      updatedAt: now,
      completedAt:
        nextStatus === "completed"
          ? existing.completedAt ?? now
          : undefined,
    };
    await ref.set(stripUndefined(updated));
    return NextResponse.json({ task: updated });
  }

  const patch = parsed.data.patch ?? {};
  const workerUpd = parsed.data.workerUpdate ?? {};
  const nextStatus = workerUpd.status ?? patch.status ?? existing.status;

  const updated: WorkerTaskRecord = {
    ...existing,
    ...patch,
    ...workerUpd,
    assignedWorkerEmail: (
      patch.assignedWorkerEmail ?? existing.assignedWorkerEmail
    ).toLowerCase(),
    status: nextStatus,
    updatedAt: now,
    completedAt:
      nextStatus === "completed" ? existing.completedAt ?? now : undefined,
  };
  await ref.set(stripUndefined(updated));
  return NextResponse.json({ task: updated });
}

export async function DELETE(request: NextRequest) {
  const actor = await requireRoleSession(request, [
    "client_admin",
    "client_manager",
  ]);
  if (!actor || !actor.tenantId || actor.subscriptionStatus !== "active") {
    return NextResponse.json(
      { error: "Only Client Admin or Manager can delete tasks." },
      { status: 403 }
    );
  }

  const taskId = request.nextUrl.searchParams.get("taskId");
  if (!taskId) {
    return NextResponse.json({ error: "taskId required" }, { status: 400 });
  }

  const adminDb = getFirebaseAdminDb();
  await adminDb
    .collection("tenants")
    .doc(actor.tenantId)
    .collection("tasks")
    .doc(taskId)
    .delete();
  return NextResponse.json({ ok: true });
}
