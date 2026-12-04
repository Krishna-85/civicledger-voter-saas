import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    mode: process.env.NEXT_PUBLIC_DATA_PROVIDER ?? "local",
    timestamp: new Date().toISOString(),
  });
}
