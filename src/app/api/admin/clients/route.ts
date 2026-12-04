import { NextResponse, type NextRequest } from "next/server";
import { createClientAccountSchema } from "@/domain/schemas";
import { requireRoleSession } from "@/lib/auth/server-session";
import { getFirebaseAdminAuth, getFirebaseAdminDb } from "@/lib/firebase/admin";
import type {
  ManualPaymentRecord,
  SubscriptionRecord,
  TenantClient,
  TenantSettingsRecord,
} from "@/domain/types";

function buildReceiptNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `RCP-${datePart}-${suffix}`;
}

export async function POST(request: NextRequest) {
  const actor = await requireRoleSession(request, ["super_admin"]);
  if (!actor) {
    return NextResponse.json(
      { error: "Only verified Super Admin can provision client accounts." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createClientAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const email = input.email.toLowerCase();

  try {
    const adminAuth = getFirebaseAdminAuth();
    const adminDb = getFirebaseAdminDb();

    const userRecord = await adminAuth.createUser({
      email,
      password: input.temporaryPassword,
      displayName: input.name,
    });

    const now = new Date().toISOString();
    const tenantId = adminDb.collection("tenants").doc().id;
    const subscriptionId = adminDb.collection("subscriptions").doc().id;
    const initialStatus = input.activateImmediately
      ? "active"
      : "pending_activation";

    await adminAuth.setCustomUserClaims(userRecord.uid, {
      role: "client_admin",
      tenantId,
      subscriptionStatus: initialStatus,
    });

    const client: TenantClient = {
      id: tenantId,
      name: input.name,
      organizationName: input.organizationName,
      email,
      phone: input.phone || undefined,
      subscriptionStatus: initialStatus,
      subscriptionId,
      createdAt: now,
      updatedAt: now,
    };

    const subscription: SubscriptionRecord = {
      id: subscriptionId,
      tenantId,
      planName: input.planName,
      durationMonths: input.durationMonths,
      status: initialStatus,
      startDate: input.startDate,
      expiresAt: input.expiresAt,
      notes: input.paymentNotes || undefined,
      createdAt: now,
      updatedAt: now,
    };

    const paymentRef = adminDb.collection("payments").doc();
    const payment: ManualPaymentRecord | null =
      input.cashAmountInr > 0
        ? {
            id: paymentRef.id,
            tenantId,
            subscriptionId,
            amountInr: input.cashAmountInr,
            paymentMethod: "cash",
            receiptNumber: buildReceiptNumber(),
            receivedAt: now,
            notes: input.paymentNotes || undefined,
            recordedByUserId: actor.userId,
            createdAt: now,
          }
        : null;

    const settings: TenantSettingsRecord = {
      id: "default",
      tenantId,
      organizationName: input.organizationName,
      defaultState: "",
      defaultDistrict: "",
      defaultConstituency: "",
      locale: "en",
      tablePageSize: 25,
      updatedAt: now,
    };

    const batch = adminDb.batch();
    batch.set(adminDb.collection("tenants").doc(tenantId), client);
    batch.set(adminDb.collection("subscriptions").doc(subscriptionId), subscription);
    if (payment) {
      batch.set(paymentRef, payment);
    }
    batch.set(adminDb.collection("users").doc(userRecord.uid), {
      id: userRecord.uid,
      email,
      displayName: input.name,
      role: "client_admin",
      tenantId,
      isActive: true,
      mustResetPassword: false,
      createdAt: now,
      updatedAt: now,
    });
    batch.set(
      adminDb
        .collection("tenants")
        .doc(tenantId)
        .collection("settings")
        .doc("default"),
      settings
    );

    const logRef = adminDb.collection("auditLogs").doc();
    batch.set(logRef, {
      id: logRef.id,
      tenantId,
      actorUserId: actor.userId,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: "client.created",
      entityType: "client",
      entityId: tenantId,
      summary: `Registered client "${client.organizationName}" (${initialStatus})`,
      metadata: {
        planName: subscription.planName,
        durationMonths: subscription.durationMonths,
      },
      createdAt: now,
    });

    await batch.commit();

    return NextResponse.json({
      client,
      subscription,
      payment,
      account: {
        id: userRecord.uid,
        email,
        displayName: input.name,
        role: "client_admin",
        tenantId,
        isActive: true,
        mustResetPassword: false,
        createdAt: now,
        updatedAt: now,
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to provision client.",
      },
      { status: 500 }
    );
  }
}
