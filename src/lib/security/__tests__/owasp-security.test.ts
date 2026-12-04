import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { getLocalDb } from "@/lib/db/dexie";
import { signSessionToken, verifySessionToken } from "@/lib/auth/session-signing";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  assertTenantPermission,
  canBackupRestore,
  canDeleteVoters,
  canEditTenantSettings,
  canEditVoters,
  canImportExport,
  canManageWorkers,
  hasWorkerPermission,
} from "@/lib/auth/rbac";
import {
  escapeCsvCell,
  sanitizePlainText,
  sanitizeSpreadsheetValue,
} from "@/lib/security/sanitize";
import { buildSafeMapsHref } from "@/lib/utils";
import { voterInputSchema } from "@/domain/schemas";
import { localVoterRepository } from "@/repositories/local/voter-repository";
import { localContactRepository } from "@/repositories/local/contact-repository";
import { localTaskRepository } from "@/repositories/local/task-repository";
import { localPannaRepository } from "@/repositories/local/panna-repository";
import { localGrievanceRepository } from "@/repositories/local/grievance-repository";
import type { SessionPayload } from "@/domain/types";

async function clearDb() {
  const db = getLocalDb();
  await Promise.all(db.tables.map((t) => t.clear()));
}

describe("OWASP Security, Auth, IDOR, XSS & Injection Defense Suite", () => {
  beforeEach(async () => {
    await clearDb();
  });

  it("rejects forged, tampered, malformed, and expired HMAC session tokens", async () => {
    const validSession: SessionPayload = {
      userId: "user-1",
      email: "worker@tenant-a.org",
      displayName: "Worker",
      role: "field_worker",
      tenantId: "tenant-a",
      tenantName: "Tenant A",
      subscriptionStatus: "active",
      permissions: ["view_voters"],
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      mode: "local_adapter",
    };

    const token = await signSessionToken(validSession);
    const verified = await verifySessionToken(token);
    expect(verified?.userId).toBe("user-1");

    // Tamper payload to elevate privilege from field_worker -> super_admin without re-signing
    const [, sig] = token.split(".");
    const escalatedB64 = btoa(
      JSON.stringify({ ...validSession, role: "super_admin", tenantId: null })
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(await verifySessionToken(`${escalatedB64}.${sig}`)).toBeNull();

    // Flip 1 character in signature
    const flippedSig =
      (sig!.startsWith("A") ? "B" : "A") + sig!.slice(1);
    expect(
      await verifySessionToken(`${token.split(".")[0]}.${flippedSig}`)
    ).toBeNull();

    // Malformed tokens
    expect(await verifySessionToken(undefined)).toBeNull();
    expect(await verifySessionToken("")).toBeNull();
    expect(await verifySessionToken("invalid.token")).toBeNull();

    // Expired token
    const expiredToken = await signSessionToken({
      ...validSession,
      expiresAt: new Date(Date.now() - 10_000).toISOString(),
    });
    expect(await verifySessionToken(expiredToken)).toBeNull();
  });

  it("verifies PBKDF2 password hashes safely and rejects wrong passwords", async () => {
    const { hashHex, saltHex } = await hashPassword("StrongPass@2026");
    expect(hashHex).not.toContain("StrongPass");
    expect(await verifyPassword("StrongPass@2026", hashHex, saltHex)).toBe(true);
    expect(await verifyPassword("WrongPass@2026", hashHex, saltHex)).toBe(false);
  });

  it("blocks cross-tenant IDOR across voters, contacts, tasks, panna, and grievances", async () => {
    const voterA = await localVoterRepository.create("tenant-a", {
      voterName: "Asha Devi",
      relativeName: "Ramesh",
      relationType: "spouse",
      age: 34,
      gender: "female",
      state: "UP",
      district: "Lucknow",
      constituency: "Central",
      pollingStation: "School 1",
      boothNumber: "101",
      partNumber: "1",
      serialNumber: "1",
      village: "Alambagh",
      houseNumber: "10",
      address: "10 Alambagh",
      dataSource: "manual",
      status: "active",
      outreachStatus: "pending",
    });

    await expect(
      localVoterRepository.update("tenant-b", voterA.id, {
        voterName: "Tampered",
      })
    ).rejects.toThrow();

    expect(await localVoterRepository.getById("tenant-b", voterA.id)).toBeNull();

    const contactA = await localContactRepository.create("tenant-a", {
      fullName: "Ravi",
      phone: "9876543210",
      address: "10 Alambagh",
      village: "Alambagh",
      boothNumber: "101",
      category: "resident",
    });
    await expect(
      localContactRepository.update("tenant-b", contactA.id, { fullName: "Hacked" })
    ).rejects.toThrow(/not found/i);

    const taskA = await localTaskRepository.create(
      "tenant-a",
      {
        title: "Booth check",
        taskType: "general",
        priority: "medium",
        status: "pending",
        assignedWorkerId: "w1",
        assignedWorkerName: "Worker 1",
        assignedWorkerEmail: "w1@a.org",
      },
      { userId: "admin-a", displayName: "Admin A" }
    );
    await expect(
      localTaskRepository.updateWorkerProgress(
        "tenant-b",
        taskA.id,
        { status: "completed" },
        "w1@a.org"
      )
    ).rejects.toThrow(/not found/i);

    const pannaA = await localPannaRepository.createMany("tenant-a", [
      {
        boothNumber: "101",
        pannaName: "Panna 1",
        serialFrom: 1,
        serialTo: 30,
        assignedWorkerId: "w1",
        assignedWorkerName: "Worker 1",
        assignedWorkerEmail: "w1@a.org",
      },
    ]);
    await expect(
      localPannaRepository.toggleHouseVisited(
        "tenant-b",
        pannaA[0]!.id,
        "101::10",
        true,
        "w1@a.org"
      )
    ).rejects.toThrow(/not found/i);

    const grvA = await localGrievanceRepository.create(
      "tenant-a",
      {
        citizenName: "Mohan",
        boothNumber: "101",
        village: "Alambagh",
        category: "water",
        title: "Tap broken",
        description: "Near school",
        priority: "medium",
      },
      { userId: "w1", displayName: "Worker 1" }
    );
    await expect(
      localGrievanceRepository.updateStatus("tenant-b", grvA.id, {
        status: "resolved",
      })
    ).rejects.toThrow(/not found/i);
  });

  it("enforces RBAC + granular worker permissions and fails closed on unticked modules", () => {
    expect(canEditVoters("field_worker")).toBe(true);
    expect(canDeleteVoters("field_worker")).toBe(false);
    expect(canManageWorkers("field_worker")).toBe(false);
    expect(canImportExport("field_worker")).toBe(false);
    expect(canBackupRestore("field_worker")).toBe(false);
    expect(canEditTenantSettings("client_manager")).toBe(false);
    expect(canEditTenantSettings("client_admin")).toBe(true);

    const restrictedSession: SessionPayload = {
      userId: "u2",
      email: "limited@tenant.org",
      displayName: "Limited Worker",
      role: "field_worker",
      tenantId: "t1",
      tenantName: "T1",
      subscriptionStatus: "active",
      permissions: ["view_voters"],
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      mode: "local_adapter",
    };

    expect(hasWorkerPermission(restrictedSession, "view_voters")).toBe(true);
    expect(hasWorkerPermission(restrictedSession, "edit_voters")).toBe(false);
    expect(hasWorkerPermission(restrictedSession, "view_contacts")).toBe(false);
    expect(hasWorkerPermission(restrictedSession, "polling_war_room")).toBe(false);
    expect(hasWorkerPermission(restrictedSession, "panna_doorstep")).toBe(false);
    expect(hasWorkerPermission(restrictedSession, "grievances")).toBe(false);
    expect(hasWorkerPermission(restrictedSession, "roll_audit")).toBe(false);

    expect(() =>
      assertTenantPermission(null, ["client_admin"], "delete data")
    ).toThrow(/Authentication required/);
    expect(() =>
      assertTenantPermission(restrictedSession, ["client_admin"], "manage billing")
    ).toThrow(/not authorized/);
  });

  it("blocks XSS URI schemes, open redirects, HTML injection, and spreadsheet DDE formula injection", () => {
    expect(buildSafeMapsHref("javascript:alert(document.cookie)")).toBeNull();
    expect(buildSafeMapsHref("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(buildSafeMapsHref("vbscript:msgbox(1)")).toBeNull();
    expect(buildSafeMapsHref("https://evil.phishing.example/redirect")).toBeNull();
    expect(buildSafeMapsHref("https://maps.google.com/?q=28.61,77.23")).toContain(
      "https://maps.google.com/"
    );

    const payloads = [
      "=CMD|'/C calc'!A0",
      "+1+1",
      "-2+3",
      "@SUM(1,2)",
      "\t=HYPERLINK(\"http://evil\")",
      "\r=1+1",
    ];
    for (const p of payloads) {
      expect(sanitizeSpreadsheetValue(p).startsWith("'")).toBe(true);
      expect(escapeCsvCell(p).startsWith("\"'")).toBe(true);
    }

    expect(sanitizePlainText("<script>alert(1)</script>Hello\u0000")).toBe(
      "scriptalert(1)/scriptHello"
    );
  });

  it("rejects under-age electors and stripped/malformed schema inputs", () => {
    const res = voterInputSchema.safeParse({
      voterName: "Minor",
      relativeName: "Guardian",
      relationType: "father",
      age: 15,
      gender: "male",
      state: "UP",
      district: "Lucknow",
      constituency: "Central",
      pollingStation: "School",
      boothNumber: "101",
      village: "Alambagh",
    });
    expect(res.success).toBe(false);
  });
});
