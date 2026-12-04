import { NextResponse } from "next/server";
import { getFirebaseAdminConfig } from "@/lib/firebase/admin";

export async function GET() {
  const adminCfg = getFirebaseAdminConfig();
  return NextResponse.json({
    status: "ok",
    mode: process.env.NEXT_PUBLIC_DATA_PROVIDER ?? "local",
    firebaseAdminConfigured: Boolean(adminCfg),
    privateKeyLooksPem: Boolean(
      adminCfg?.privateKey.includes("BEGIN PRIVATE KEY")
    ),
    authSecretConfigured: Boolean(
      process.env.AUTH_SESSION_SECRET &&
        process.env.AUTH_SESSION_SECRET.trim().length >= 16
    ),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    timestamp: new Date().toISOString(),
  });
}
