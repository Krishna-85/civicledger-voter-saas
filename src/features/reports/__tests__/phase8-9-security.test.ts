import { describe, expect, it } from "vitest";
import { computeFullTenantReport } from "@/features/reports/report-calc";
import {
  inferColumnMapping,
  mapRawRowsToVoters,
} from "@/lib/import-export/parser";
import {
  draftsToVoterInputs,
  parseVoterRollOcrText,
} from "@/lib/import-export/ocr-voter-parser";
import {
  visionResponseToDrafts,
  visionRollResponseSchema,
} from "@/lib/import-export/vision-ocr";
import { reconstructStructuredTextFromWordBoxes } from "@/lib/import-export/image-preprocess";
import {
  escapeCsvCell,
  sanitizeSpreadsheetValue,
} from "@/lib/security/sanitize";
import {
  assertTenantPermission,
  canBackupRestore,
  canDeleteVoters,
  canEditVoters,
  canImportExport,
  canManageWorkers,
  hasWorkerPermission,
} from "@/lib/auth/rbac";
import { matchesSmartQuery } from "@/lib/search/phonetic";
import {
  firebaseGrievanceRepository,
  firebasePannaRepository,
  firebaseTaskRepository,
} from "@/repositories/firebase/adapters";
import {
  buildPhoneDigitsForWhatsApp,
  buildSafeMapsHref,
} from "@/lib/utils";
import { buildVoterSlipText } from "@/features/voters/VoterSlipModal";
import {
  buildBoothShareMessage,
  buildContactShareMessage,
  buildFamilySlipsMessage,
  buildVoterListShareMessage,
  buildWhatsAppUrl,
} from "@/lib/export-share";
import {
  firebaseContactRepository,
  firebaseVoterRepository,
} from "@/repositories/firebase/adapters";
import { FirebaseNotConfiguredError } from "@/repositories/firebase";
import type { SessionPayload, VoterRecord } from "@/domain/types";

describe("Phase 8-12 Reporting, Import Parser, Security & Firebase Guards", () => {
  it("neutralizes CSV and spreadsheet formula injection payloads", () => {
    expect(escapeCsvCell("=CMD('calc')")).toBe(`"'=CMD('calc')"`);
    expect(escapeCsvCell("+1+1")).toBe(`"'+1+1"`);
    expect(escapeCsvCell("-2+3")).toBe(`"'-2+3"`);
    expect(escapeCsvCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`);
    expect(sanitizeSpreadsheetValue("=HYPERLINK(\"http://evil\")")).toMatch(
      /^'/
    );
    expect(escapeCsvCell("Normal Name")).toBe(`"Normal Name"`);
  });

  it("enforces RBAC role permissions accurately", () => {
    expect(canEditVoters("field_worker")).toBe(true);
    expect(canDeleteVoters("field_worker")).toBe(false);
    expect(canDeleteVoters("client_manager")).toBe(true);
    expect(canBackupRestore("client_manager")).toBe(false);
    expect(canBackupRestore("client_admin")).toBe(true);

    const workerSession: SessionPayload = {
      userId: "u1",
      email: "w@org.in",
      displayName: "Worker",
      role: "field_worker",
      tenantId: "t1",
      tenantName: "Org",
      subscriptionStatus: "active",
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      mode: "local_adapter",
    };
    expect(() =>
      assertTenantPermission(workerSession, ["client_admin"], "restore backup")
    ).toThrow(/not authorized/);
  });

  it("auto-maps CSV headers and computes demographic/booth report metrics", () => {
    const mapping = inferColumnMapping([
      "voter_name",
      "epic_id",
      "relative_name",
      "booth_number",
      "village",
      "age",
      "gender",
    ]);
    expect(mapping.voterName).toBe("voter_name");
    expect(mapping.epicId).toBe("epic_id");

    const parsed = mapRawRowsToVoters(
      [
        {
          voter_name: "Sita Devi",
          epic_id: "UP7788990",
          relative_name: "Mohan Lal",
          booth_number: "102",
          village: "Gomti Nagar",
          age: "29",
          gender: "female",
        },
      ],
      mapping,
      {
        state: "UP",
        district: "Lucknow",
        constituency: "East",
        pollingStation: "School B",
        fileType: "csv",
      }
    );
    expect(parsed[0].mapped?.voterName).toBe("Sita Devi");

    const mockVoter: VoterRecord = {
      id: "v1",
      tenantId: "t1",
      ...parsed[0].mapped!,
      normalizedVoterName: "sita devi",
      normalizedRelativeName: "mohan lal",
      status: "verified",
      completenessScore: 90,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    const report = computeFullTenantReport({
      voters: [mockVoter],
      booths: [],
      surveys: [],
      responses: [],
    });
    expect(report.totalVoters).toBe(1);
    expect(report.verifiedVoters).toBe(1);
    expect(report.qualityGaps.missingAge).toBe(0);
    expect(report.qualityGaps.missingMobile).toBe(1);
    expect(report.ageBreakdown.find((b) => b.label === "26-35")?.count).toBe(1);
  });

  it("throws FirebaseNotConfiguredError when Firebase adapters are called in local mode", () => {
    expect(() =>
      firebaseVoterRepository.queryVoters({ tenantId: "t1" })
    ).toThrow(FirebaseNotConfiguredError);
  });

  it("builds safe Google Maps links, WhatsApp digits, and formatted voter slips", () => {
    expect(buildSafeMapsHref("javascript:alert(1)")).toBeNull();
    expect(buildSafeMapsHref("28.6139,77.2090")).toBe(
      "https://www.google.com/maps/search/?api=1&query=28.6139%2C77.2090"
    );
    expect(buildSafeMapsHref("https://maps.google.com/?q=School")).toBe(
      "https://maps.google.com/?q=School"
    );
    expect(buildSafeMapsHref(undefined, "GPS North Alambagh")).toBe(
      "https://www.google.com/maps/search/?api=1&query=GPS%20North%20Alambagh"
    );

    expect(buildPhoneDigitsForWhatsApp("98765 43210")).toBe("919876543210");
    expect(buildPhoneDigitsForWhatsApp("+91-98765-43210")).toBe("919876543210");
    expect(buildPhoneDigitsForWhatsApp("123")).toBeNull();

    const slip = buildVoterSlipText(
      {
        id: "v1",
        tenantId: "t1",
        voterName: "Sita Devi",
        normalizedVoterName: "sita devi",
        epicId: "UP7788990",
        relativeName: "Mohan Lal",
        normalizedRelativeName: "mohan lal",
        relationType: "spouse",
        age: 29,
        gender: "female",
        state: "UP",
        district: "Lucknow",
        constituency: "East",
        pollingStation: "School B",
        boothNumber: "102",
        partNumber: "4",
        serialNumber: "18",
        village: "Gomti Nagar",
        houseNumber: "12B",
        address: "12B Gomti Nagar",
        dataSource: "manual",
        status: "verified",
        completenessScore: 95,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
      "Lucknow Booth Desk",
      "https://maps.google.com/?q=School+B"
    );
    expect(slip).toContain("Sita Devi");
    expect(slip).toContain("EPIC ID: UP7788990");
    expect(slip).toContain("Booth No: 102");
    expect(slip).toContain("S.No: 18");
    expect(slip).toContain("https://maps.google.com/?q=School+B");

    expect(buildWhatsAppUrl("Hello", "9876543210")).toBe(
      "https://wa.me/919876543210?text=Hello"
    );
    expect(buildWhatsAppUrl("Hello")).toBe("https://wa.me/?text=Hello");

    const contactText = buildContactShareMessage(
      {
        id: "c1",
        tenantId: "t1",
        fullName: "Rakesh Sharma",
        normalizedName: "rakesh sharma",
        phone: "9876543210",
        address: "House 22, Alambagh",
        village: "Lucknow",
        boothNumber: "102",
        category: "volunteer",
        notes: "Booth desk coordinator",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
      "Lucknow Booth Desk"
    );
    expect(contactText).toContain("Rakesh Sharma");
    expect(contactText).toContain("9876543210");
    expect(contactText).toContain("Booth No: 102");

    const boothText = buildBoothShareMessage(
      {
        id: "b1",
        tenantId: "t1",
        boothNumber: "102",
        boothName: "North Wing",
        pollingStationName: "School B",
        pollingStationAddress: "Main Rd",
        village: "Alambagh",
        partNumber: "4",
        assignedWorkerIds: [],
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
      "Lucknow Booth Desk"
    );
    expect(boothText).toContain("Booth No: 102 (North Wing)");

    const familyText = buildFamilySlipsMessage(
      [
        {
          id: "v1",
          tenantId: "t1",
          voterName: "Sita Devi",
          normalizedVoterName: "sita devi",
          epicId: "UP7788990",
          relativeName: "Mohan Lal",
          normalizedRelativeName: "mohan lal",
          relationType: "spouse",
          age: 29,
          gender: "female",
          state: "UP",
          district: "Lucknow",
          constituency: "East",
          pollingStation: "School B",
          boothNumber: "102",
          partNumber: "4",
          serialNumber: "18",
          village: "Gomti Nagar",
          houseNumber: "12B",
          address: "12B Gomti Nagar",
          dataSource: "manual",
          status: "verified",
          completenessScore: 95,
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      "Lucknow Booth Desk"
    );
    expect(familyText).toContain("Family Polling Slips");
    expect(familyText).toContain("Sita Devi");

    const listText = buildVoterListShareMessage("Priority List", [], "Desk");
    expect(listText).toContain("Priority List");

    expect(() => firebaseContactRepository.listByTenant("t1")).toThrow(
      FirebaseNotConfiguredError
    );
  });

  it("parses Indian ECI multi-line blocks and compact voter list rows from OCR text", () => {
    const sampleOcr = `
1. UP1234567
Name: Asha Devi
Husband's Name: Ramesh Kumar
House No: 14A
Age: 34 Gender: Female
9876543210

2 | Mohan Lal | S/O Sohan Lal | UP7654321 | 42 | M | 22B | 9811122233
    `;
    const drafts = parseVoterRollOcrText(sampleOcr);
    expect(drafts).toHaveLength(2);
    expect(drafts[0].voterName).toBe("Asha Devi");
    expect(drafts[0].epicId).toBe("UP1234567");
    expect(drafts[0].relationType).toBe("spouse");
    expect(drafts[0].relativeName).toBe("Ramesh Kumar");
    expect(drafts[0].houseNumber).toBe("14A");
    expect(drafts[0].age).toBe(34);
    expect(drafts[0].gender).toBe("female");
    expect(drafts[0].mobileNumber).toBe("9876543210");

    expect(drafts[1].voterName).toBe("Mohan Lal");
    expect(drafts[1].epicId).toBe("UP7654321");
    expect(drafts[1].relationType).toBe("father");
    expect(drafts[1].relativeName).toBe("Sohan Lal");
    expect(drafts[1].gender).toBe("male");
    expect(drafts[1].houseNumber).toBe("22B");
    expect(drafts[1].serialNumber).toBe("2");

    const validated = draftsToVoterInputs(drafts, {
      state: "Uttar Pradesh",
      district: "Lucknow",
      constituency: "Lucknow Central",
      pollingStation: "Govt Primary School",
      boothNumber: "101",
      partNumber: "12",
      village: "Alambagh",
    });
    expect(validated).toHaveLength(2);
    expect(validated[0].input?.boothNumber).toBe("101");
    expect(validated[1].input?.epicId).toBe("UP7654321");

    const noisyHindiAndRollText = `
12 UP9988776
Narne; Kavita Sharma
Husbands Name Sunil Sharma
House No 45C
Age : 31 Gender : FEMALE
Photo is Available

13 UP5544332
निर्वाचक का नाम : राजेश वर्मा
पिता का नाम : महेश वर्मा
मकान संख्या : 18बी
आयु : 44 लिंग : पुरुष
फोटो उपलब्ध
    `;
    const noisyDrafts = parseVoterRollOcrText(noisyHindiAndRollText);
    expect(noisyDrafts).toHaveLength(2);
    expect(noisyDrafts[0].voterName).toBe("Kavita Sharma");
    expect(noisyDrafts[0].relationType).toBe("spouse");
    expect(noisyDrafts[0].relativeName).toBe("Sunil Sharma");
    expect(noisyDrafts[0].houseNumber).toBe("45C");
    expect(noisyDrafts[0].age).toBe(31);
    expect(noisyDrafts[0].gender).toBe("female");

    expect(noisyDrafts[1].voterName).toBe("राजेश वर्मा");
    expect(noisyDrafts[1].epicId).toBe("UP5544332");
    expect(noisyDrafts[1].relationType).toBe("father");
    expect(noisyDrafts[1].relativeName).toBe("महेश वर्मा");
    expect(noisyDrafts[1].gender).toBe("male");
    expect(noisyDrafts[1].age).toBe(44);

    const reconstructed = reconstructStructuredTextFromWordBoxes(
      [
        { text: "1", bbox: { x0: 10, y0: 10, x1: 22, y1: 26 } },
        { text: "Asha", bbox: { x0: 80, y0: 10, x1: 120, y1: 26 } },
        { text: "Devi", bbox: { x0: 126, y0: 10, x1: 160, y1: 26 } },
        { text: "UP1234567", bbox: { x0: 250, y0: 10, x1: 350, y1: 26 } },
      ],
      true
    );
    expect(reconstructed).toBe("1 | Asha Devi | UP1234567");

    const visionParsed = visionRollResponseSchema.parse({
      pageMeta: {
        partNumber: 434,
        village: "हनुमन्तपुरा",
        constituency: "201-भरथना",
        boothNumber: null,
      },
      voters: [
        {
          serialNumber: 61,
          epicId: "wkl4784237",
          voterName: "ज्योति कुमारी",
          relationType: "पिता का नाम",
          relativeName: "सुशील",
          houseNumber: "९",
          age: "30",
          gender: "महिला",
        },
        {
          serialNumber: 63,
          epicId: "WKL4768289",
          voterName: "पूजा",
          relationType: "पति",
          relativeName: "शैलेन्द्र कुमार",
          houseNumber: "१२",
          age: 25,
          gender: "female",
        },
      ],
    });
    const visionDrafts = visionResponseToDrafts(visionParsed);
    expect(visionDrafts).toHaveLength(2);
    expect(visionDrafts[0].epicId).toBe("WKL4784237");
    expect(visionDrafts[0].voterName).toBe("ज्योति कुमारी");
    expect(visionDrafts[0].serialNumber).toBe("61");
    expect(visionDrafts[0].houseNumber).toBe("9");
    expect(visionDrafts[0].gender).toBe("female");
    expect(visionDrafts[0].age).toBe(30);
    expect(visionDrafts[1].relationType).toBe("spouse");
    expect(visionDrafts[1].houseNumber).toBe("12");
    expect(visionDrafts[1].relativeName).toBe("शैलेन्द्र कुमार");
  });

  it("enforces field_worker RBAC safety and unconfigured firebaseTaskRepository guard", async () => {
    expect(canEditVoters("field_worker")).toBe(true);
    expect(canDeleteVoters("field_worker")).toBe(false);
    expect(canManageWorkers("field_worker")).toBe(false);
    expect(canImportExport("field_worker")).toBe(false);
    expect(canBackupRestore("field_worker")).toBe(false);

    expect(canManageWorkers("client_admin")).toBe(true);
    expect(canManageWorkers("client_manager")).toBe(true);

    expect(() => firebaseTaskRepository.listByTenant("tenant-1")).toThrow(
      /FirebaseTaskRepository\.listByTenant/
    );
    expect(() => firebasePannaRepository.listByTenant("tenant-1")).toThrow(
      /FirebasePannaRepository\.listByTenant/
    );
    expect(() => firebaseGrievanceRepository.listByTenant("tenant-1")).toThrow(
      /FirebaseGrievanceRepository\.listByTenant/
    );
  });

  it("evaluates granular worker permissions and Hinglish phonetic matching", () => {
    const customWorker = {
      userId: "u-1",
      email: "w@ward.org",
      displayName: "Worker",
      role: "field_worker" as const,
      tenantId: "t-1",
      tenantName: "Ward 12",
      subscriptionStatus: "active" as const,
      permissions: ["view_voters" as const, "polling_war_room" as const],
      issuedAt: "2026-12-01T00:00:00.000Z",
      expiresAt: "2026-12-02T00:00:00.000Z",
      mode: "local_adapter" as const,
    };

    expect(hasWorkerPermission(customWorker, "view_voters")).toBe(true);
    expect(hasWorkerPermission(customWorker, "polling_war_room")).toBe(true);
    expect(hasWorkerPermission(customWorker, "grievances")).toBe(false);
    expect(hasWorkerPermission(customWorker, "panna_doorstep")).toBe(false);
    expect(
      hasWorkerPermission({ ...customWorker, role: "client_admin" }, "roll_audit")
    ).toBe(true);

    expect(matchesSmartQuery(["रमेश कुमार", "WKL4784237"], "ramesh")).toBe(true);
    expect(matchesSmartQuery(["ज्योति कुमारी"], "jyoti")).toBe(true);
    expect(matchesSmartQuery(["सीता देवी"], "ramsh")).toBe(false);
  });
});
