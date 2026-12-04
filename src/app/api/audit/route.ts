import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getVerifiedServerSession } from "@/lib/auth/server-session";
import { getFirebaseAdminDb } from "@/lib/firebase/admin";

const auditBodySchema = z.object({
  tenantId: z.string().nullable().optional(),
  action: z.string().min(2).max(120),
  entityType: z.string().min(1).max(80),
  entityId: z.string().min(1).max(160),
  summary: z.string().min(1).max(500),
  metadata: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional(),
});

export async function GET(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_DATA_PROVIDER !== "firebase") {
    return NextResponse.json({ records: [] });
  }

  const session = await getVerifiedServerSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const maxParam = Number(request.nextUrl.searchParams.get("limit") || "50");
  const max = Number.isFinite(maxParam) ? Math.min(200, Math.max(1, maxParam)) : 50;
  const scope = request.nextUrl.searchParams.get("scope") || "tenant";

  const adminDb = getFirebaseAdminDb();
  if (scope === "global") {
    if (session.role !== "super_admin") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const snap = await adminDb
      .collection("auditLogs")
      .orderBy("createdAt", "desc")
      .limit(max)
      .get();
    return NextResponse.json({ records: snap.docs.map((d) => d.data()) });
  }

  const tenantId =
    session.role === "super_admin"
      ? request.nextUrl.searchParams.get("tenantId") || session.tenantId
      : session.tenantId;
  if (
    !tenantId ||
    !["super_admin", "client_admin", "client_manager"].includes(session.role)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const snap = await adminDb
    .collection("tenants")
    .doc(tenantId)
    .collection("auditLogs")
    .orderBy("createdAt", "desc")
    .limit(max)
    .get();

  return NextResponse.json({ records: snap.docs.map((d) => d.data()) });
}

export async function POST(request: NextRequest) {
  if (process.env.NEXT_PUBLIC_DATA_PROVIDER !== "firebase") {
    return NextResponse.json({ ok: true, mode: "local" });
  }

  const session = await getVerifiedServerSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = auditBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed" }, { status: 400 });
  }

  const targetTenantId =
    session.role === "super_admin"
      ? (parsed.data.tenantId ?? null)
      : session.tenantId;

  const adminDb = getFirebaseAdminDb();
  const now = new Date().toISOString();
  const docRef = targetTenantId
    ? adminDb
        .collection("tenants")
        .doc(targetTenantId)
        .collection("auditLogs")
        .doc()
    : adminDb.collection("auditLogs").doc();

  const record = {
    id: docRef.id,
    tenantId: targetTenantId,
    actorUserId: session.userId,
    actorEmail: session.email,
    actorRole: session.role,
    action: parsed.data.action,
    entityType: parsed.data.entityType,
    entityId: parsed.data.entityId,
    summary: parsed.data.summary,
    metadata: parsed.data.metadata ?? null,
    createdAt: now,
  };

  const writes: Promise<unknown>[] = [docRef.set(record)];
  if (targetTenantId) {
    const globalRef = adminDb.collection("auditLogs").doc(docRef.id);
    writes.push(globalRef.set(record));
  }
  await Promise.all(writes);

  return NextResponse.json({ record });
}
