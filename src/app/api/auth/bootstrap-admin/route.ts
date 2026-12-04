import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getFirebaseAdminAuth, getFirebaseAdminDb } from "@/lib/firebase/admin";

const bootstrapSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  email: z.string().trim().email(),
  password: z.string().min(10).max(128),
});

export async function GET() {
  if (process.env.NEXT_PUBLIC_DATA_PROVIDER !== "firebase") {
    return NextResponse.json({ hasSuperAdmin: false, mode: "local" });
  }
  try {
    const adminDb = getFirebaseAdminDb();
    const snap = await adminDb
      .collection("users")
      .where("role", "==", "super_admin")
      .limit(1)
      .get();
    return NextResponse.json({
      hasSuperAdmin: !snap.empty,
      mode: "firebase",
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to check Firebase bootstrap status.",
      },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_DATA_PROVIDER !== "firebase") {
    return NextResponse.json(
      { error: "Firebase bootstrap is only enabled when NEXT_PUBLIC_DATA_PROVIDER=firebase." },
      { status: 501 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = bootstrapSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const adminAuth = getFirebaseAdminAuth();
    const adminDb = getFirebaseAdminDb();

    const existing = await adminDb
      .collection("users")
      .where("role", "==", "super_admin")
      .limit(1)
      .get();

    if (!existing.empty) {
      return NextResponse.json(
        {
          error:
            "Super Admin already exists. Browser registration of privileged accounts is disabled.",
        },
        { status: 403 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const userRecord = await adminAuth.createUser({
      email,
      password: parsed.data.password,
      displayName: parsed.data.displayName,
    });

    await adminAuth.setCustomUserClaims(userRecord.uid, {
      role: "super_admin",
      tenantId: null,
      subscriptionStatus: null,
    });

    const now = new Date().toISOString();
    const batch = adminDb.batch();
    batch.set(adminDb.collection("users").doc(userRecord.uid), {
      id: userRecord.uid,
      email,
      displayName: parsed.data.displayName,
      role: "super_admin",
      tenantId: null,
      isActive: true,
      mustResetPassword: false,
      createdAt: now,
      updatedAt: now,
    });

    const logRef = adminDb.collection("auditLogs").doc();
    batch.set(logRef, {
      id: logRef.id,
      tenantId: null,
      actorUserId: userRecord.uid,
      actorEmail: email,
      actorRole: "super_admin",
      action: "super_admin.initialized",
      entityType: "user",
      entityId: userRecord.uid,
      summary: "Initialized Firebase Super Admin account",
      createdAt: now,
    });

    await batch.commit();

    return NextResponse.json({ uid: userRecord.uid, email });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to initialize Super Admin.",
      },
      { status: 500 }
    );
  }
}
