import { voterInputSchema, type VoterInput } from "@/domain/schemas";
import type { RelationType, VoterGender } from "@/domain/types";

export interface ScannedVoterDraft {
  tempId: string;
  selected: boolean;
  voterName: string;
  epicId: string;
  relativeName: string;
  relationType: RelationType;
  age?: number;
  gender: VoterGender;
  serialNumber: string;
  houseNumber: string;
  mobileNumber: string;
  fieldNotes: string;
}

export interface ScanVoterDefaults {
  state: string;
  district: string;
  constituency: string;
  pollingStation: string;
  boothNumber: string;
  partNumber: string;
  village: string;
}

const EPIC_REGEX =
  /\b([A-Z]{2,4}(?:[\/\-]\d{2,4}){2,3}\d{2,6}|[A-Z]{2,4}\d{6,10})\b/i;
const MOBILE_REGEX = /(?:\+?91[\s\-]?)?([6-9]\d{9})\b/;

const ECI_NOISE_REGEX =
  /^(?:photo\s*(?:is\s*)?(?:not\s*)?available|available|deleted|electoral\s*roll|assembly\s*constituency|section\s*(?:no|name)|part\s*no|page\s*\d*|फोटो\s*उपलब्ध|उपलब्ध|निर्वाचक\s*नामावली)$/i;

function cleanFieldValue(raw: string): string {
  return raw
    .replace(/^[\s:;|.\-–]+/, "")
    .replace(/[\s|]+$/, "")
    .replace(/\b(?:photo\s*(?:is\s*)?(?:not\s*)?available|available)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeOcrLine(line: string): string {
  return line
    .replace(/[|_]{2,}/g, " | ")
    .replace(/\bNarne\b/gi, "Name")
    .replace(/\bFathers\b/gi, "Father's")
    .replace(/\bHusbands\b/gi, "Husband's")
    .replace(/\bMothers\b/gi, "Mother's")
    .replace(/\bHusb\.?\s*Name\b/gi, "Husband's Name")
    .replace(/\s+/g, " ")
    .trim();
}

function parseGenderToken(raw: string): VoterGender | null {
  const s = raw.toLowerCase();
  if (
    /\b(female|woman)\b/i.test(s) ||
    /(?:^|[\s:/(,])(महिला|स्त्री)(?:$|[\s),./])/u.test(s) ||
    /(?:^|\s|\(|\/|:)f(?:\s|\)|$|\/|,)/i.test(s)
  ) {
    return "female";
  }
  if (
    /\b(male|man)\b/i.test(s) ||
    /(?:^|[\s:/(,])पुरुष(?:$|[\s),./])/u.test(s) ||
    /(?:^|\s|\(|\/|:)m(?:\s|\)|$|\/|,)/i.test(s)
  ) {
    return "male";
  }
  if (
    /\b(other|third)\b/i.test(s) ||
    /(?:^|[\s:/(,])अन्य(?:$|[\s),./])/u.test(s)
  ) {
    return "other";
  }
  return null;
}

function parseLabeledValue(line: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const match = line.match(re);
    if (match && match[1]) {
      const cleaned = cleanFieldValue(match[1]);
      if (cleaned) return cleaned;
    }
  }
  return null;
}

function isBlockStarter(line: string): boolean {
  if (/^\s*(?:#|s\.?\s*no\.?|sr\.?\s*no\.?)?\s*\d{1,4}[\.\)]\s+\S+/i.test(line)) {
    return true;
  }
  if (
    /^\s*(?:\d{1,4}\s+)?(?:voter\s*name|elector(?:'s)?\s*name|name|निर्वाचक\s*का\s*नाम|नाम)\s*[:;\-]/i.test(
      line
    )
  ) {
    return true;
  }
  if (/^\s*\d{1,4}\s+[A-Z]{2,4}[\/\-]?\d{5,}/i.test(line)) {
    return true;
  }
  if (EPIC_REGEX.test(line) && line.trim().length <= 30) {
    return true;
  }
  return false;
}

function parseSingleBlock(lines: string[], idx: number): ScannedVoterDraft | null {
  const cleanedLines = lines
    .map(normalizeOcrLine)
    .filter((l) => l.length > 0 && !ECI_NOISE_REGEX.test(l));

  if (cleanedLines.length === 0) return null;

  const joined = cleanedLines.join(" | ");
  const epicMatch = joined.match(EPIC_REGEX);
  const mobileMatch = joined.match(MOBILE_REGEX);

  let voterName = "";
  let relativeName = "";
  let relationType: RelationType = "father";
  let age: number | undefined;
  let gender: VoterGender = "unspecified";
  let serialNumber = "";
  let houseNumber = "";

  const firstLine = cleanedLines[0] ?? "";
  const serialMatch = firstLine.match(
    /^\s*(?:#|s\.?\s*no\.?|sr\.?\s*no\.?)?\s*(\d{1,4})(?:[\.\)\s|,\-]+|$)/i
  );
  if (serialMatch?.[1]) {
    serialNumber = serialMatch[1];
  }

  const unusedDescriptiveLines: string[] = [];

  for (const line of cleanedLines) {
    let matchedStructured = false;

    const labeledName = parseLabeledValue(line, [
      /(?:elector(?:'s)?\s*name|voter(?:'s)?\s*name|निर्वाचक\s*(?:का\s*)?नाम|मतदाता\s*(?:का\s*)?नाम|नाम)\s*[:;\-]\s*([^|]+)$/i,
      /^name\s*[:;\-]\s*([^|]+)$/i,
    ]);
    if (labeledName && !voterName) {
      voterName = labeledName
        .replace(EPIC_REGEX, "")
        .replace(/\b(?:age|gender|sex|house)\b.*$/i, "")
        .trim();
      matchedStructured = true;
    }

    const husbandVal = parseLabeledValue(line, [
      /(?:husband(?:'s)?\s*(?:name)?|पति\s*(?:का\s*)?नाम|w\/o)\s*[:;\-]?\s*([^|,]+?)(?=\s*(?:age|gender|sex|house|h\.?\s*no|$))/i,
    ]);
    const fatherVal = parseLabeledValue(line, [
      /(?:father(?:'s)?\s*(?:name)?|पिता\s*(?:का\s*)?नाम|s\/o|d\/o)\s*[:;\-]?\s*([^|,]+?)(?=\s*(?:age|gender|sex|house|h\.?\s*no|$))/i,
    ]);
    const motherVal = parseLabeledValue(line, [
      /(?:mother(?:'s)?\s*(?:name)?|माता\s*(?:का\s*)?नाम)\s*[:;\-]?\s*([^|,]+?)(?=\s*(?:age|gender|sex|house|h\.?\s*no|$))/i,
    ]);
    const relVal = parseLabeledValue(line, [
      /(?:relative(?:'s)?\s*name|guardian(?:'s)?\s*name|संबंधी|अन्य)\s*[:;\-]\s*([^|,]+)$/i,
    ]);

    if (husbandVal && !relativeName) {
      relationType = "spouse";
      relativeName = husbandVal;
      matchedStructured = true;
    } else if (fatherVal && !relativeName) {
      relationType = "father";
      relativeName = fatherVal;
      matchedStructured = true;
    } else if (motherVal && !relativeName) {
      relationType = "mother";
      relativeName = motherVal;
      matchedStructured = true;
    } else if (relVal && !relativeName) {
      relationType = "guardian";
      relativeName = relVal;
      matchedStructured = true;
    }

    const hNo = parseLabeledValue(line, [
      /(?:house\s*(?:no\.?|number)?|h\.?\s*no\.?|मकान\s*(?:नं\.?|संख्या)?)\s*[:;\-#]?\s*([A-Z0-9\/\-]+)/i,
    ]);
    if (hNo && !houseNumber) {
      houseNumber = hNo;
      matchedStructured = true;
    }

    const ageMatch = line.match(
      /(?:age|आयु|उम्र)\s*[:;\-]?\s*(\d{2,3})\b/i
    );
    if (ageMatch?.[1] && !age) {
      const parsed = Number(ageMatch[1]);
      if (parsed >= 18 && parsed <= 120) age = parsed;
      matchedStructured = true;
    }

    const g = parseGenderToken(line);
    if (g && gender === "unspecified") {
      gender = g;
      matchedStructured = true;
    }

    if (!matchedStructured) {
      const candidateLine = line
        .replace(/^\s*(?:#|s\.?\s*no\.?)?\s*\d{1,4}[\.\)\s]+/i, "")
        .replace(EPIC_REGEX, "")
        .replace(MOBILE_REGEX, "")
        .trim();
      if (
        candidateLine.length >= 3 &&
        /^[\p{L}\p{M}\s.'-]+$/u.test(candidateLine) &&
        !ECI_NOISE_REGEX.test(candidateLine)
      ) {
        unusedDescriptiveLines.push(candidateLine);
      }
    }
  }

  // Inline / Pipe-separated row fallback (even when age/gender partially matched above!)
  if (!voterName && cleanedLines.length === 1) {
    let working = firstLine
      .replace(/^\s*(?:#|s\.?\s*no\.?|sr\.?\s*no\.?)?\s*\d{1,4}[\.\)\s|,\-]+/i, "")
      .replace(EPIC_REGEX, " ")
      .replace(MOBILE_REGEX, " ")
      .replace(/(?:age|आयु)\s*[:;\-]?\s*\d{2,3}\b/gi, " ")
      .replace(
        /(?:house\s*(?:no\.?|number)?|h\.?\s*no\.?)\s*[:;\-#]?\s*[A-Z0-9\/\-]+/gi,
        " "
      );

    const inlineRel = working.match(
      /\b(w\/o|s\/o|d\/o|c\/o)\s+([a-zA-Z\u0900-\u097F\s.]{2,45}?)(?=\s*(?:\||,|\d{2}\b|$))/i
    );
    if (inlineRel) {
      const tag = inlineRel[1].toLowerCase();
      relationType =
        tag === "w/o" ? "spouse" : tag === "c/o" ? "guardian" : "father";
      if (!relativeName) {
        relativeName = cleanFieldValue(inlineRel[2]);
      }
      working = working.replace(inlineRel[0], " | ");
    }

    const segments = working
      .split(/[|;\t]+/)
      .map((s) => cleanFieldValue(s))
      .filter((s) => s.length >= 1);

    const usableSegments = segments.filter((seg) => {
      if (/^\d{1,3}$/.test(seg)) {
        const n = Number(seg);
        if (!age && n >= 18 && n <= 120) age = n;
        return false;
      }
      if (/^(?:m|f|male|female|other|पुरुष|महिला)$/i.test(seg)) {
        const g = parseGenderToken(seg);
        if (g && gender === "unspecified") gender = g;
        return false;
      }
      return seg.length >= 2;
    });

    if (usableSegments[0]) voterName = usableSegments[0];
    if (!relativeName && usableSegments[1]) {
      relativeName = usableSegments[1];
      if (!houseNumber && usableSegments[2] && usableSegments[2].length <= 16) {
        houseNumber = usableSegments[2].replace(/^H#?/i, "");
      }
    } else if (!houseNumber && usableSegments[1] && usableSegments[1].length <= 16) {
      houseNumber = usableSegments[1].replace(/^H#?/i, "");
    }
  }

  // Multi-line card positional fallback (when OCR clipped "Name:" / "Father's Name:" prefix)
  if (!voterName && unusedDescriptiveLines.length > 0) {
    voterName = unusedDescriptiveLines.shift() ?? "";
  }
  if (!relativeName && unusedDescriptiveLines.length > 0) {
    relativeName = unusedDescriptiveLines.shift() ?? "";
  }

  const cleanName = voterName.replace(/[^\p{L}\p{M}\p{N}\s.'-]/gu, "").trim();
  const epicId = epicMatch ? epicMatch[1].toUpperCase() : "";
  if (cleanName.length < 2 && !epicId) {
    return null;
  }

  return {
    tempId: `scan-${idx + 1}-${cleanName.slice(0, 6) || epicId}`,
    selected: true,
    voterName: cleanName || `Voter ${epicId}`,
    epicId,
    relativeName: relativeName || "Not Specified",
    relationType,
    age,
    gender,
    serialNumber,
    houseNumber,
    mobileNumber: mobileMatch ? mobileMatch[1] : "",
    fieldNotes: "Scanned via Camera OCR",
  };
}

/**
 * Parses raw OCR or pasted text from an Indian Voter List / ECI Roll into
 * editable Voter drafts while honoring strict civic data minimization.
 */
export function parseVoterRollOcrText(rawText: string): ScannedVoterDraft[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const rawParagraphs = normalized
    .split(/\n{2,}/)
    .map((p) =>
      p
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
    )
    .filter((lines) => lines.length > 0);

  const blocks: string[][] = [];
  for (const para of rawParagraphs) {
    const starterCount = para.filter((l) => isBlockStarter(l)).length;
    if (para.length > 1 && starterCount >= 2) {
      let current: string[] = [];
      for (const line of para) {
        const isOnlyNameLabel =
          /^\s*(?:voter\s*name|elector(?:'s)?\s*name|name|निर्वाचक\s*का\s*नाम|नाम)\s*[:;\-]/i.test(
            line
          );
        const currentOnlyHeaderOrEpic =
          current.length > 0 &&
          current.every(
            (prev) =>
              EPIC_REGEX.test(prev) ||
              /^\s*(?:#|s\.?\s*no\.?)?\s*\d{1,4}[\.\)\s]*$/i.test(prev)
          ) &&
          !current.some((prev) =>
            /(?:voter\s*name|elector(?:'s)?\s*name|name|नाम)\s*[:;\-]/i.test(prev)
          );

        if (
          current.length > 0 &&
          isBlockStarter(line) &&
          !(isOnlyNameLabel && currentOnlyHeaderOrEpic)
        ) {
          blocks.push(current);
          current = [line];
        } else {
          current.push(line);
        }
      }
      if (current.length > 0) blocks.push(current);
    } else {
      blocks.push(para);
    }
  }

  const drafts: ScannedVoterDraft[] = [];
  blocks.forEach((lines, idx) => {
    const parsed = parseSingleBlock(lines, idx);
    if (parsed) drafts.push(parsed);
  });
  return drafts;
}

export function draftsToVoterInputs(
  drafts: ScannedVoterDraft[],
  defaults: ScanVoterDefaults
): Array<{ draft: ScannedVoterDraft; input: VoterInput | null; error?: string }> {
  return drafts
    .filter((d) => d.selected)
    .map((draft) => {
      const candidate = {
        voterName: draft.voterName,
        epicId: draft.epicId,
        relativeName: draft.relativeName || "Not Specified",
        relationType: draft.relationType,
        age: draft.age,
        gender: draft.gender,
        state: defaults.state || "Uttar Pradesh",
        district: defaults.district || "Lucknow",
        constituency: defaults.constituency || "Constituency",
        pollingStation:
          defaults.pollingStation || `Station ${defaults.boothNumber || "1"}`,
        boothNumber: defaults.boothNumber,
        partNumber: defaults.partNumber,
        serialNumber: draft.serialNumber,
        village: defaults.village,
        houseNumber: draft.houseNumber,
        address: draft.houseNumber
          ? `H# ${draft.houseNumber}, ${defaults.village}`
          : defaults.village,
        mobileNumber: draft.mobileNumber,
        dataSource: "field_survey" as const,
        status: "active" as const,
        outreachStatus: "pending" as const,
        fieldNotes: draft.fieldNotes,
      };
      const res = voterInputSchema.safeParse(candidate);
      if (!res.success) {
        return {
          draft,
          input: null,
          error: res.error.issues[0]?.message ?? "Invalid voter fields",
        };
      }
      return { draft, input: res.data };
    });
}
