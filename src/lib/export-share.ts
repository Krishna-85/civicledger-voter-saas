"use client";

import * as XLSX from "xlsx";
import type {
  BoothRecord,
  ContactRecord,
  VoterRecord,
} from "@/domain/types";
import {
  escapeCsvCell,
  sanitizeSpreadsheetValue,
} from "@/lib/security/sanitize";
import {
  buildPhoneDigitsForWhatsApp,
  buildSafeMapsHref,
} from "@/lib/utils";

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Exports arbitrary tabular rows into a formula-safe .xlsx Excel workbook.
 */
export function exportRowsToExcel({
  sheetName,
  fileName,
  rows,
}: {
  sheetName: string;
  fileName: string;
  rows: Array<Record<string, string | number | boolean | null | undefined>>;
}): void {
  const safeRows = rows.map((row) => {
    const clean: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(row)) {
      if (typeof v === "number" || typeof v === "boolean") {
        clean[k] = v;
      } else {
        clean[k] = sanitizeSpreadsheetValue(String(v ?? ""));
      }
    }
    return clean;
  });
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(safeRows);
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31) || "Data");
  const normalizedName = fileName.toLowerCase().endsWith(".xlsx")
    ? fileName
    : `${fileName}.xlsx`;
  XLSX.writeFile(wb, normalizedName);
}

/**
 * Exports arbitrary headers + rows into a formula-safe UTF-8 CSV file.
 */
export function exportRowsToCsv({
  fileName,
  headers,
  rows,
}: {
  fileName: string;
  headers: string[];
  rows: Array<Array<string | number | undefined | null>>;
}): void {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName.toLowerCase().endsWith(".csv")
    ? fileName
    : `${fileName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Renders an A4 print/Save-as-PDF sheet inside an offscreen iframe so popup
 * blockers never interrupt the user. Works cleanly across all lists & tables.
 */
export function exportTableToPdf({
  title,
  subtitle,
  organizationName,
  headers,
  rows,
}: {
  title: string;
  subtitle?: string;
  organizationName?: string;
  headers: string[];
  rows: Array<Array<string | number | undefined | null>>;
}): void {
  if (typeof document === "undefined") return;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  const headCells = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
  const bodyRows = rows
    .map(
      (r) =>
        `<tr>${r.map((cell) => `<td>${escapeHtml(cell ?? "—")}</td>`).join("")}</tr>`
    )
    .join("");

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>
      @page { size: A4 portrait; margin: 12mm; }
      body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
      .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #5865F2; padding-bottom: 8px; margin-bottom: 12px; }
      .org { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #5865F2; }
      h1 { margin: 2px 0 0 0; font-size: 17px; }
      .meta { text-align: right; font-size: 10px; color: #475569; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; vertical-align: top; }
      th { background: #f1f5f9; font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; color: #334155; }
      tr:nth-child(even) td { background: #f8fafc; }
      .footer { margin-top: 12px; font-size: 9px; color: #64748b; text-align: right; }
    </style>
  </head>
  <body>
    <div class="header">
      <div>
        ${organizationName ? `<div class="org">${escapeHtml(organizationName)}</div>` : ""}
        <h1>${escapeHtml(title)}</h1>
        ${subtitle ? `<div style="font-size:11px;color:#475569;margin-top:2px;">${escapeHtml(subtitle)}</div>` : ""}
      </div>
      <div class="meta">
        <div>Total Records: <strong>${rows.length}</strong></div>
        <div>Generated: ${escapeHtml(new Date().toLocaleString("en-IN"))}</div>
      </div>
    </div>
    <table>
      <thead><tr>${headCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
    <div class="footer">CivicLedger Operational Export</div>
  </body>
</html>`;

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1500);
    }
  }, 150);
}

/**
 * Builds a https://wa.me URL targeting a normalized phone number (if valid)
 * or opens WhatsApp recipient picker when no phone is provided.
 */
export function buildWhatsAppUrl(text: string, phone?: string): string {
  const digits = buildPhoneDigitsForWhatsApp(phone);
  const encoded = encodeURIComponent(text);
  return digits
    ? `https://wa.me/${digits}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function openWhatsAppShare(text: string, phone?: string): void {
  if (typeof window === "undefined") return;
  const href = buildWhatsAppUrl(text, phone);
  window.open(href, "_blank", "noopener,noreferrer");
}

export function buildVoterSlipMessage(
  voter: VoterRecord,
  organizationName: string,
  booth?: BoothRecord | null
): string {
  const mapsHref = buildSafeMapsHref(
    booth?.mapsUrl,
    `${voter.pollingStation}, ${voter.village}, ${voter.district}`
  );
  const lines = [
    `*${organizationName} — Polling Booth Slip*`,
    `Voter: ${voter.voterName}`,
    `${voter.relationType.toUpperCase()}: ${voter.relativeName}`,
    `EPIC ID: ${voter.epicId || "—"}`,
    `Booth No: ${voter.boothNumber} | Part: ${voter.partNumber || "—"} | S.No: ${voter.serialNumber || "—"}`,
    `Polling Station: ${voter.pollingStation}`,
    `Village/Address: ${voter.houseNumber ? `H# ${voter.houseNumber}, ` : ""}${voter.village}`,
  ];
  if (mapsHref) {
    lines.push(`Directions: ${mapsHref}`);
  }
  return lines.join("\n");
}

export function buildFamilySlipsMessage(
  members: VoterRecord[],
  organizationName: string,
  booth?: BoothRecord | null
): string {
  if (members.length === 0) return "";
  const first = members[0]!;
  const mapsHref = buildSafeMapsHref(
    booth?.mapsUrl,
    `${first.pollingStation}, ${first.village}, ${first.district}`
  );
  const lines = [
    `*${organizationName} — Family Polling Slips*`,
    `House #${first.houseNumber || "—"} · ${first.village} (Booth ${first.boothNumber})`,
    `Polling Station: ${first.pollingStation}`,
    "",
  ];
  members.forEach((m, i) => {
    lines.push(
      `${i + 1}. *${m.voterName}* (${m.relationType}: ${m.relativeName}) | EPIC: ${m.epicId || "—"} | Part: ${m.partNumber || "—"} | S.No: ${m.serialNumber || "—"}`
    );
  });
  if (mapsHref) {
    lines.push("", `Station Maps: ${mapsHref}`);
  }
  return lines.join("\n");
}

export function buildBoothShareMessage(
  booth: BoothRecord,
  organizationName: string,
  counts?: { total: number; verified: number; reached: number }
): string {
  const mapsHref = buildSafeMapsHref(
    booth.mapsUrl,
    `${booth.pollingStationName} ${booth.village}`
  );
  const lines = [
    `*${organizationName} — Polling Booth Info*`,
    `Booth No: ${booth.boothNumber} (${booth.boothName})`,
    `Polling Station: ${booth.pollingStationName}`,
    `Village/Locality: ${booth.village}${booth.pollingStationAddress ? ` (${booth.pollingStationAddress})` : ""}`,
    `Part No: ${booth.partNumber || "—"}`,
  ];
  if (counts) {
    lines.push(
      `Voters: ${counts.total} | Verified: ${counts.verified} | Reached: ${counts.reached}`
    );
  }
  if (mapsHref) {
    lines.push(`Directions: ${mapsHref}`);
  }
  return lines.join("\n");
}

export function buildVoterListShareMessage(
  listName: string,
  voters: VoterRecord[],
  organizationName: string
): string {
  const preview = voters.slice(0, 20);
  const lines = [
    `*${organizationName} — ${listName}*`,
    `Total Voters: ${voters.length}`,
    "",
    ...preview.map(
      (v, idx) =>
        `${idx + 1}. ${v.voterName} (Booth ${v.boothNumber}, S.No ${v.serialNumber || "—"})${v.mobileNumber ? ` · ${v.mobileNumber}` : ""}`
    ),
  ];
  if (voters.length > preview.length) {
    lines.push(`...and ${voters.length - preview.length} more.`);
  }
  return lines.join("\n");
}

export function buildContactShareMessage(
  contact: ContactRecord,
  organizationName: string
): string {
  const lines = [
    `*${organizationName} — Contact Details*`,
    `Name: ${contact.fullName}`,
    `Mobile: ${contact.phone}`,
    `Address: ${contact.address}${contact.village ? `, ${contact.village}` : ""}`,
    contact.boothNumber ? `Booth No: ${contact.boothNumber}` : "",
    contact.notes ? `Note: ${contact.notes}` : "",
  ].filter(Boolean);
  return lines.join("\n");
}

/**
 * Generates a branded Visual PNG Voter Slip Card suitable for direct WhatsApp image sharing.
 */
export function downloadVoterSlipPng(
  voter: VoterRecord,
  organizationName: string,
  booth?: BoothRecord | null
): boolean {
  if (typeof document === "undefined") return false;
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 600;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#5865F2";
  ctx.fillRect(0, 0, canvas.width, 118);

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 24px sans-serif";
  ctx.fillText(organizationName.slice(0, 48), 42, 48);
  ctx.font = "600 18px sans-serif";
  ctx.fillStyle = "#e0e7ff";
  ctx.fillText("OFFICIAL POLLING BOOTH INFORMATION SLIP", 42, 84);

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 2;
  ctx.fillRect(36, 146, canvas.width - 72, 390);
  ctx.strokeRect(36, 146, canvas.width - 72, 390);

  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 34px sans-serif";
  ctx.fillText(voter.voterName, 64, 206);

  ctx.fillStyle = "#475569";
  ctx.font = "600 22px sans-serif";
  ctx.fillText(
    `${voter.relationType.toUpperCase()}: ${voter.relativeName}`,
    64,
    244
  );

  ctx.fillStyle = "#eef2ff";
  ctx.fillRect(64, 272, canvas.width - 128, 76);
  ctx.fillStyle = "#3730a3";
  ctx.font = "bold 24px monospace";
  ctx.fillText(
    `BOOTH: ${voter.boothNumber}   |   PART: ${voter.partNumber || "—"}   |   S.NO: ${voter.serialNumber || "—"}`,
    84,
    318
  );

  ctx.fillStyle = "#1e293b";
  ctx.font = "600 22px sans-serif";
  ctx.fillText(`EPIC ID: ${voter.epicId || "—"}`, 64, 392);
  ctx.fillText(
    `Age / Gender: ${voter.age ?? "—"} / ${voter.gender}`,
    520,
    392
  );

  ctx.fillStyle = "#334155";
  ctx.font = "20px sans-serif";
  ctx.fillText(
    `Polling Station: ${(booth?.pollingStationName || voter.pollingStation).slice(0, 62)}`,
    64,
    442
  );
  ctx.fillText(
    `Address: ${voter.houseNumber ? `H# ${voter.houseNumber}, ` : ""}${voter.village}`,
    64,
    480
  );

  ctx.fillStyle = "#64748b";
  ctx.font = "16px sans-serif";
  ctx.fillText(
    "Carry valid Photo ID to the Polling Station · CivicLedger Voter Desk",
    42,
    572
  );

  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = `voter-slip-booth-${voter.boothNumber}-sno-${voter.serialNumber || voter.id.slice(0, 6)}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return true;
}
