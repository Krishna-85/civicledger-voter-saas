import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { subscriptionStatusSchema } from "@/domain/schemas";
import { requireRoleSession } from "@/lib/auth/server-session";
import { getFirebaseAdminAuth, getFirebaseAdminDb } from "@/lib/firebase/admin";
import type { ManualPaymentRecord, SubscriptionRecord } from "@/domain/types";

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_status"),
    status: subscriptionStatusSchema,
    reason: z.string().optional(),
  }),
  z.object({
    action: z.literal("renew"),
    durationMonths: z.number().int().min(1).max(60),
    newExpiresAt: z.string().min(10),
    cashAmountInr: z.number().min(0),
    notes: z.string().optional(),
  }),
]);

function buildReceiptNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `RCP-${datePart}-${suffix}`;
}

async function syncTenantUserClaims(
  tenantId: string,
  subscriptionStatus: string
): Promise<void> {
  const adminAuth = getFirebaseAdminAuth();
  const adminDb = getFirebaseAdminDb();
  const usersSnap = await adminDb
    .collection("users")
    .where("tenantId", "==", tenantId)
    .get();

  await Promise.all(
    usersSnap.docs.map(async (doc) => {
      const data = doc.data();
      await adminAuth.setCustomUserClaims(doc.id, {
        role: data.role,
        tenantId,
        subscriptionStatus,
        ...(Array.isArray(data.permissions)
          ? { permissions: data.permissions }
          : {}),
      });
      if (subscriptionStatus !== "active") {
        await adminAuth.revokeRefreshTokens(doc.id).catch(() => undefined);
      }
    })
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ subscriptionId: string }> }
) {
  const actor = await requireRoleSession(request, ["super_admin"]);
  if (!actor) {
    return NextResponse.json(
      { error: "Only Super Admin can modify subscriptions." },
      { status: 403 }
    );
  }

  const { subscriptionId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const adminDb = getFirebaseAdminDb();
    const subRef = adminDb.collection("subscriptions").doc(subscriptionId);
    const subSnap = await subRef.get();
    if (!subSnap.exists) {
      return NextResponse.json(
        { error: "Subscription not found." },
        { status: 404 }
      );
    }

    const existing = subSnap.data() as SubscriptionRecord;
    const now = new Date().toISOString();

    if (parsed.data.action === "update_status") {
      const nextStatus = parsed.data.status;
      const updated: SubscriptionRecord = {
        ...existing,
        status: nextStatus,
        notes: parsed.data.reason ?? existing.notes,
        updatedAt: now,
      };
      const batch = adminDb.batch();
      batch.set(subRef, updated);
      batch.update(adminDb.collection("tenants").doc(existing.tenantId), {
        subscriptionStatus: nextStatus,
        updatedAt: now,
      });
      const logRef = adminDb.collection("auditLogs").doc();
      batch.set(logRef, {
        id: logRef.id,
        tenantId: existing.tenantId,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: "subscription.status_changed",
        entityType: "subscription",
        entityId: subscriptionId,
        summary: `Subscription changed from ${existing.status} to ${nextStatus}`,
        createdAt: now,
      });
      await batch.commit();
      await syncTenantUserClaims(existing.tenantId, nextStatus);
      return NextResponse.json({ subscription: updated });
    }

    const updated: SubscriptionRecord = {
      ...existing,
      durationMonths: parsed.data.durationMonths,
      expiresAt: parsed.data.newExpiresAt,
      status: "active",
      notes: parsed.data.notes ?? existing.notes,
      updatedAt: now,
    };

    const payRef = adminDb.collection("payments").doc();
    const payment: ManualPaymentRecord = {
      id: payRef.id,
      tenantId: existing.tenantId,
      subscriptionId,
      amountInr: parsed.data.cashAmountInr,
      paymentMethod: "cash",
      receiptNumber: buildReceiptNumber(),
      receivedAt: now,
      notes: parsed.data.notes,
      recordedByUserId: actor.userId,
      createdAt: now,
    };

    const batch = adminDb.batch();
    batch.set(subRef, updated);
    batch.update(adminDb.collection("tenants").doc(existing.tenantId), {
      subscriptionStatus: "active",
      updatedAt: now,
    });
    batch.set(payRef, payment);
    const logRef = adminDb.collection("auditLogs").doc();
    batch.set(logRef, {
      id: logRef.id,
      tenantId: existing.tenantId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "subscription.renewed",
      entityType: "subscription",
      entityId: subscriptionId,
      summary: `Renewed subscription for ${parsed.data.durationMonths} months (Receipt ${payment.receiptNumber})`,
      createdAt: now,
    });
    await batch.commit();
    await syncTenantUserClaims(existing.tenantId, "active");

    return NextResponse.json({ subscription: updated, payment });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Subscription update failed.",
      },
      { status: 500 }
    );
  }
}
