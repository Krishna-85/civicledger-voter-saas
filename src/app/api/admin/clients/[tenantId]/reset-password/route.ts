import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRoleSession } from "@/lib/auth/server-session";
import { getFirebaseAdminAuth, getFirebaseAdminDb } from "@/lib/firebase/admin";

const resetPasswordSchema = z.object({
  newPassword: z.string().min(8).max(128),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tenantId: string }> }
) {
  const actor = await requireRoleSession(request, ["super_admin"]);
  if (!actor) {
    return NextResponse.json(
      { error: "Only Super Admin can reset client passwords." },
      { status: 403 }
    );
  }

  const { tenantId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters." },
      { status: 400 }
    );
  }

  try {
    const adminAuth = getFirebaseAdminAuth();
    const adminDb = getFirebaseAdminDb();

    const userSnap = await adminDb
      .collection("users")
      .where("tenantId", "==", tenantId)
      .where("role", "==", "client_admin")
      .limit(1)
      .get();

    if (userSnap.empty) {
      return NextResponse.json(
        { error: "Primary client admin account not found." },
        { status: 404 }
      );
    }

    const userDoc = userSnap.docs[0]!;
    const userData = userDoc.data();
    await adminAuth.updateUser(userDoc.id, {
      password: parsed.data.newPassword,
    });
    await adminAuth.revokeRefreshTokens(userDoc.id).catch(() => undefined);

    const now = new Date().toISOString();
    await Promise.all([
      userDoc.ref.update({ updatedAt: now }),
      adminDb.collection("auditLogs").add({
        tenantId,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: "client.password_reset",
        entityType: "user",
        entityId: userDoc.id,
        summary: `Super Admin updated login password for ${userData.email}`,
        createdAt: now,
      }),
    ]);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to reset client password.",
      },
      { status: 500 }
    );
  }
}
