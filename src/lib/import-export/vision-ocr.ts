import { z } from "zod";
import type { ScannedVoterDraft } from "@/lib/import-export/ocr-voter-parser";

const DEVANAGARI_DIGITS = "०१२३४५६७८९";

export function normalizeDevanagariDigits(value: string): string {
  return value.replace(/[०-९]/g, (ch) => {
    const idx = DEVANAGARI_DIGITS.indexOf(ch);
    return idx >= 0 ? String(idx) : ch;
  });
}

export const visionVoterItemSchema = z.object({
  serialNumber: z.union([z.string(), z.number()]).nullable().optional().default(""),
  epicId: z.string().nullable().optional().default(""),
  voterName: z.string().min(1),
  relativeName: z.string().nullable().optional().default("Not Specified"),
  relationType: z.string().nullable().optional().default("father"),
  houseNumber: z.union([z.string(), z.number()]).nullable().optional().default(""),
  age: z.union([z.number(), z.string()]).nullable().optional(),
  gender: z.string().nullable().optional().default("unspecified"),
  mobileNumber: z.string().nullable().optional().default(""),
});

export const visionRollResponseSchema = z.object({
  pageMeta: z
    .object({
      partNumber: z.union([z.string(), z.number()]).nullable().optional().default(""),
      village: z.string().nullable().optional().default(""),
      constituency: z.string().nullable().optional().default(""),
      boothNumber: z.union([z.string(), z.number()]).nullable().optional().default(""),
    })
    .nullable()
    .optional()
    .default({ partNumber: "", village: "", constituency: "", boothNumber: "" }),
  voters: z.array(visionVoterItemSchema).default([]),
});

export type VisionRollResponse = z.infer<typeof visionRollResponseSchema>;

export function normalizeVisionGender(
  raw?: string | null
): "male" | "female" | "other" | "unspecified" {
  const s = (raw ?? "").toLowerCase().trim();
  if (s === "female" || s === "f" || s.includes("महिला") || s.includes("स्त्री")) {
    return "female";
  }
  if (s === "male" || s === "m" || s.includes("पुरुष")) {
    return "male";
  }
  if (s === "other" || s.includes("अन्य")) return "other";
  return "unspecified";
}

export function normalizeVisionRelation(
  raw?: string | null
): "father" | "spouse" | "mother" | "guardian" | "other" {
  const s = (raw ?? "").toLowerCase().trim();
  if (
    s === "spouse" ||
    s === "husband" ||
    s.includes("पति") ||
    s.includes("w/o")
  ) {
    return "spouse";
  }
  if (s === "mother" || s.includes("माता")) return "mother";
  if (s === "guardian" || s.includes("अन्य") || s.includes("c/o")) {
    return "guardian";
  }
  if (s === "other") return "other";
  return "father";
}

export function visionResponseToDrafts(
  parsed: VisionRollResponse
): ScannedVoterDraft[] {
  return parsed.voters.map((v, idx) => {
    const normalizedAgeStr =
      v.age !== null && v.age !== undefined
        ? normalizeDevanagariDigits(String(v.age)).trim()
        : "";
    const rawAge = /^\d{2,3}$/.test(normalizedAgeStr)
      ? Number(normalizedAgeStr)
      : undefined;
    const validAge =
      rawAge !== undefined && rawAge >= 18 && rawAge <= 120 ? rawAge : undefined;

    const serialStr = normalizeDevanagariDigits(
      String(v.serialNumber ?? "")
    ).trim();
    const houseStr = normalizeDevanagariDigits(
      String(v.houseNumber ?? "")
    ).trim();
    const epicStr = normalizeDevanagariDigits(v.epicId ?? "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "");

    return {
      tempId: `ai-scan-${idx + 1}-${serialStr || idx + 1}`,
      selected: true,
      voterName: v.voterName.trim(),
      epicId: epicStr,
      relativeName: (v.relativeName ?? "").trim() || "Not Specified",
      relationType: normalizeVisionRelation(v.relationType),
      age: validAge,
      gender: normalizeVisionGender(v.gender),
      serialNumber: serialStr,
      houseNumber: houseStr,
      mobileNumber: normalizeDevanagariDigits(v.mobileNumber ?? "").trim(),
      fieldNotes: "Scanned via AI Vision",
    };
  });
}

export const GEMINI_VOTER_ROLL_PROMPT = `You are a high-precision Indian Electoral Roll (ECI / State Election Commission) OCR extractor.
Inspect EVERY voter card box on this image carefully in order.

CRITICAL EXTRACTION RULES:
1. Distinguish carefully between:
   - "पिता का नाम" / "Father's Name" -> relationType: "father"
   - "पति का नाम" / "Husband's Name" -> relationType: "spouse"
   - "माता का नाम" / "Mother's Name" -> relationType: "mother"
   Look closely at "पि" vs "प" on the second line before deciding!
2. Read every Hindi Devanagari consonant and matra literally as printed (do not guess common words — e.g. "राघवेन्द्र" vs "राजेन्द्र", "बृजेन्द्र" vs "वृजेन्द्र", "सिद्धार्थ बौद्ध").
3. Extract ONLY these civic roll fields (do NOT include caste, religion, or political fields):
   - pageMeta (if header/footer is visible):
     - partNumber (e.g. "भाग संख्या : 434" -> "434")
     - village (e.g. "अनुभाग संख्या और नाम : 1-हनुमन्तपुरा" -> "1-हनुमन्तपुरा")
     - constituency (e.g. "201-भरथना")
     - boothNumber ("" if not printed)
   - voters (array of EVERY voter card visible in this image):
     - serialNumber (the box number e.g. "61", "62", ...)
     - epicId (top-right alphanumeric ID e.g. "WKL4784237", "UP/66/303/0819048")
     - voterName (exact Hindi or English name after "नाम" / "Name")
     - relationType ("father" | "spouse" | "mother" | "guardian" | "other")
     - relativeName (exact Hindi or English relative name)
     - houseNumber (digits/text after "मकान संख्या" / "House No", e.g. "9", "12", "14A")
     - age (integer 18..120)
     - gender ("male" | "female" | "other" | "unspecified")
     - mobileNumber ("" if not printed)

Return strict JSON:
{
  "pageMeta": { "partNumber": "", "village": "", "constituency": "", "boothNumber": "" },
  "voters": [ { "serialNumber": "", "epicId": "", "voterName": "", "relationType": "father", "relativeName": "", "houseNumber": "", "age": 30, "gender": "female", "mobileNumber": "" } ]
}`;
