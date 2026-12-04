import * as XLSX from "xlsx";
import { voterInputSchema, type VoterInput } from "@/domain/schemas";
import type { RelationType, VoterGender } from "@/domain/types";

export interface ImportDefaults {
  state: string;
  district: string;
  constituency: string;
  pollingStation: string;
  fileType: "csv" | "xlsx";
}

export interface ParsedImportRow {
  rowNumber: number;
  raw: Record<string, string>;
  mapped: VoterInput | null;
  error?: string;
}

const HEADER_ALIASES: Record<keyof VoterInput, string[]> = {
  voterName: ["votername", "voter_name", "name", "full_name", "elector_name"],
  epicId: ["epicid", "epic_id", "epic", "voter_id", "id_card"],
  relativeName: [
    "relativename",
    "relative_name",
    "father_name",
    "husband_name",
    "guardian_name",
    "relative",
  ],
  relationType: ["relationtype", "relation_type", "relation"],
  age: ["age", "voter_age"],
  gender: ["gender", "sex"],
  state: ["state"],
  district: ["district"],
  constituency: ["constituency", "ac_name", "assembly"],
  pollingStation: [
    "pollingstation",
    "polling_station",
    "station",
    "ps_name",
  ],
  boothNumber: ["boothnumber", "booth_number", "booth", "booth_no"],
  partNumber: ["partnumber", "part_number", "part", "part_no"],
  serialNumber: ["serialnumber", "serial_number", "serial", "s_no", "sno"],
  village: ["village", "locality", "ward", "town"],
  houseNumber: ["housenumber", "house_number", "house", "house_no"],
  address: ["address", "full_address"],
  mobileNumber: ["mobilenumber", "mobile_number", "mobile", "phone"],
  dataSource: ["datasource", "data_source"],
  status: ["status"],
  outreachStatus: ["outreachstatus", "outreach_status", "outreach"],
  votedOnPollDay: ["votedonpollday", "voted_on_poll_day", "voted"],
  assistanceRequested: ["assistancerequested", "assistance_requested", "pickup_needed"],
  fieldNotes: ["fieldnotes", "field_notes", "notes", "remark", "remarks"],
};

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");
}

export function inferColumnMapping(
  headers: string[]
): Partial<Record<keyof VoterInput, string>> {
  const mapping: Partial<Record<keyof VoterInput, string>> = {};
  const normalizedPairs = headers.map((h) => ({
    raw: h,
    norm: normalizeHeader(h),
  }));

  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as Array<
    [keyof VoterInput, string[]]
  >) {
    const match = normalizedPairs.find(
      (p) => aliases.includes(p.norm) || p.norm === field.toLowerCase()
    );
    if (match) {
      mapping[field] = match.raw;
    }
  }
  return mapping;
}

function normalizeGender(val: string | undefined): VoterGender {
  const v = (val ?? "").trim().toLowerCase();
  if (v === "m" || v === "male") return "male";
  if (v === "f" || v === "female") return "female";
  if (v === "o" || v === "other" || v === "third") return "other";
  return "unspecified";
}

function normalizeRelation(val: string | undefined): RelationType {
  const v = (val ?? "").trim().toLowerCase();
  if (v === "mother" || v === "m") return "mother";
  if (v === "spouse" || v === "husband" || v === "wife" || v === "h" || v === "w")
    return "spouse";
  if (v === "guardian" || v === "g") return "guardian";
  if (v === "other") return "other";
  return "father";
}

export function extractSheetRowsFromBuffer(
  buffer: ArrayBuffer,
  fileName: string
): { headers: string[]; rows: Record<string, string>[] } {
  const workbook = XLSX.read(buffer, { type: "array" });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error(`No worksheet found in "${fileName}".`);
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
  });

  const rows: Record<string, string>[] = rawObjects.map((obj) => {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      clean[k] = String(v ?? "").trim();
    }
    return clean;
  });

  const headers =
    rows.length > 0 ? Object.keys(rows[0]) : [];
  return { headers, rows };
}

export function mapRawRowsToVoters(
  rows: Record<string, string>[],
  mapping: Partial<Record<keyof VoterInput, string>>,
  defaults: ImportDefaults,
  onProgress?: (processed: number, total: number) => void
): ParsedImportRow[] {
  const results: ParsedImportRow[] = [];
  const total = rows.length;

  for (let i = 0; i < rows.length; i += 1) {
    const raw = rows[i];
    const get = (field: keyof VoterInput) => {
      const col = mapping[field];
      return col ? (raw[col] ?? "").trim() : "";
    };

    const ageRaw = get("age");
    const parsedAge = ageRaw ? Number(ageRaw) : undefined;

    const candidate = {
      voterName: get("voterName"),
      epicId: get("epicId"),
      relativeName: get("relativeName"),
      relationType: normalizeRelation(get("relationType")),
      age:
        typeof parsedAge === "number" && !Number.isNaN(parsedAge)
          ? Math.trunc(parsedAge)
          : undefined,
      gender: normalizeGender(get("gender")),
      state: get("state") || defaults.state || "India",
      district: get("district") || defaults.district || "District",
      constituency:
        get("constituency") || defaults.constituency || "Constituency",
      pollingStation:
        get("pollingStation") ||
        defaults.pollingStation ||
        `Station ${get("boothNumber") || "1"}`,
      boothNumber: get("boothNumber"),
      partNumber: get("partNumber"),
      serialNumber: get("serialNumber"),
      village: get("village"),
      houseNumber: get("houseNumber"),
      address: get("address"),
      mobileNumber: get("mobileNumber"),
      dataSource:
        defaults.fileType === "xlsx"
          ? ("xlsx_import" as const)
          : ("csv_import" as const),
      status: "active" as const,
    };

    const parsed = voterInputSchema.safeParse(candidate);
    if (parsed.success) {
      results.push({ rowNumber: i + 2, raw, mapped: parsed.data });
    } else {
      const issue = parsed.error.issues[0];
      results.push({
        rowNumber: i + 2,
        raw,
        mapped: null,
        error: `${issue?.path.join(".") || "row"}: ${issue?.message || "Invalid row"}`,
      });
    }

    if (onProgress && ((i + 1) % 50 === 0 || i + 1 === total)) {
      onProgress(i + 1, total);
    }
  }

  return results;
}
