import { describe, expect, it } from "vitest";
import { voterInputSchema } from "@/domain/schemas";
import {
  canAccessAdmin,
  canAccessClientApp,
  parseSessionCookieValue,
} from "@/lib/auth/session";
import { calculateVoterCompleteness, normalizeText } from "@/lib/utils";
import type { SessionPayload } from "@/domain/types";

describe("Phase 1 Domain & Security Contracts", () => {
  it("validates voter records and rejects minors under 18", () => {
    const valid = voterInputSchema.safeParse({
      voterName: "Aarav Sharma",
      epicId: "ABC1234567",
      relativeName: "Rajesh Sharma",
      relationType: "father",
      age: 29,
      gender: "male",
      state: "Uttar Pradesh",
      district: "Lucknow",
      constituency: "Lucknow Central",
      pollingStation: "Govt Primary School",
      boothNumber: "104",
      village: "Alambagh",
    });
    expect(valid.success).toBe(true);

    const underage = voterInputSchema.safeParse({
      voterName: "Minor Person",
      relativeName: "Parent",
      relationType: "father",
      age: 16,
      gender: "male",
      state: "UP",
      district: "Lucknow",
      constituency: "Central",
      pollingStation: "School",
      boothNumber: "104",
      village: "Alambagh",
    });
    expect(underage.success).toBe(false);
  });

  it("normalizes text and computes completeness deterministically", () => {
    expect(normalizeText("  Aarav   Sharma ")).toBe("aarav sharma");
    const score = calculateVoterCompleteness({
      voterName: "Aarav",
      relativeName: "Rajesh",
      boothNumber: "104",
      village: "Alambagh",
      pollingStation: "School",
    });
    expect(score).toBe(50);
  });

  it("enforces RBAC and active subscription status", () => {
    const future = new Date(Date.now() + 3600_000).toISOString();
    const past = new Date(Date.now() - 3600_000).toISOString();

    const adminSession: SessionPayload = {
      userId: "u1",
      email: "owner@platform.com",
      displayName: "Owner",
      role: "super_admin",
      tenantId: null,
      tenantName: null,
      subscriptionStatus: null,
      issuedAt: new Date().toISOString(),
      expiresAt: future,
      mode: "local_adapter",
    };
    expect(canAccessAdmin(adminSession.role)).toBe(true);
    expect(canAccessClientApp(adminSession)).toBe(false);

    const activeClient: SessionPayload = {
      ...adminSession,
      role: "client_admin",
      tenantId: "tenant-1",
      tenantName: "Org 1",
      subscriptionStatus: "active",
    };
    expect(canAccessAdmin(activeClient.role)).toBe(false);
    expect(canAccessClientApp(activeClient)).toBe(true);

    const expiredClient: SessionPayload = {
      ...activeClient,
      subscriptionStatus: "expired",
    };
    expect(canAccessClientApp(expiredClient)).toBe(false);

    const parsedExpiredCookie = parseSessionCookieValue(
      encodeURIComponent(JSON.stringify({ ...activeClient, expiresAt: past }))
    );
    expect(parsedExpiredCookie).toBeNull();
  });
});
