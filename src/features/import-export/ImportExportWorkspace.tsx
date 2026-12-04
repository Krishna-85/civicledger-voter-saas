"use client";

import React, { useCallback, useEffect, useState } from "react";
import * as XLSX from "xlsx";
import {
  AlertTriangle,
  Archive,
  Camera,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Printer,
  ShieldAlert,
  Upload,
} from "lucide-react";
import type {
  ContactRecord,
  ImportHistoryRecord,
  SessionPayload,
  VoterRecord,
} from "@/domain/types";
import type { VoterInput } from "@/domain/schemas";
import { canImportExport, canResolveDuplicates } from "@/lib/auth/rbac";
import { exportRowsToExcel, exportTableToPdf } from "@/lib/export-share";
import {
  escapeCsvCell,
  sanitizeSpreadsheetValue,
} from "@/lib/security/sanitize";
import {
  extractSheetRowsFromBuffer,
  inferColumnMapping,
  mapRawRowsToVoters,
  type ImportDefaults,
  type ParsedImportRow,
} from "@/lib/import-export/parser";
import {
  auditRepository,
  contactRepository,
  reportRepository,
  settingsRepository,
  voterRepository,
  type DuplicateGroup,
} from "@/repositories";
import { formatTabularNumber } from "@/lib/utils";
import { useToast } from "@/components/providers/AppProviders";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ShimmerProgress,
  Skeleton,
} from "@/components/ui/primitives";
import { TenantGate } from "@/components/layout/TenantGate";
import { VoterListScannerModal } from "@/features/voters/VoterListScannerModal";

type WorkspaceTab = "import" | "export_print" | "duplicates";

function ImportExportInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const { pushToast } = useToast();
  const canImport = canImportExport(session.role);
  const canDedupe = canResolveDuplicates(session.role);

  const [tab, setTab] = useState<WorkspaceTab>("import");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [history, setHistory] = useState<ImportHistoryRecord[]>([]);
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [loading, setLoading] = useState(true);

  // Import state
  const [fileName, setFileName] = useState("");
  const [fileType, setFileType] = useState<"csv" | "xlsx">("csv");
  const [progress, setProgress] = useState(0);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [columnMapping, setColumnMapping] = useState<
    Partial<Record<keyof VoterInput, string>>
  >({});
  const [importDefaults, setImportDefaults] = useState<ImportDefaults | null>(
    null
  );
  const [parsedRows, setParsedRows] = useState<ParsedImportRow[]>([]);
  const [skipDuplicates, setSkipDuplicates] = useState(true);

  // Print filter
  const [printBooth, setPrintBooth] = useState("");

  const loadAll = useCallback(async () => {
    const [v, h, d, c] = await Promise.all([
      voterRepository.listAllByTenant(session.tenantId),
      reportRepository.listImportHistory(session.tenantId),
      voterRepository.findDuplicateGroups(session.tenantId),
      contactRepository.listByTenant(session.tenantId),
    ]);
    setVoters(v);
    setHistory(h);
    setDuplicateGroups(d);
    setContacts(c);
    setLoading(false);
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      voterRepository.listAllByTenant(session.tenantId),
      reportRepository.listImportHistory(session.tenantId),
      voterRepository.findDuplicateGroups(session.tenantId),
      contactRepository.listByTenant(session.tenantId),
    ])
      .then(([v, h, d, c]) => {
        if (!active) return;
        setVoters(v);
        setHistory(h);
        setDuplicateGroups(d);
        setContacts(c);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId]);

  async function runChunkedMapping(
    rows: Record<string, string>[],
    mapping: Partial<Record<keyof VoterInput, string>>,
    defaults: ImportDefaults
  ) {
    setParsing(true);
    setProgress(10);
    const allParsed: ParsedImportRow[] = [];
    const chunkSize = 100;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const slice = rows.slice(i, i + chunkSize);
      const mappedSlice = mapRawRowsToVoters(slice, mapping, defaults).map(
        (r, idx) => ({ ...r, rowNumber: i + idx + 2 })
      );
      allParsed.push(...mappedSlice);
      const pct =
        rows.length > 0
          ? Math.min(100, Math.round(((i + slice.length) / rows.length) * 100))
          : 100;
      setProgress(pct);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    setParsedRows(allParsed);
    setProgress(100);
    setParsing(false);
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    const ext = file.name.toLowerCase().endsWith(".xlsx") ? "xlsx" : "csv";
    setFileName(file.name);
    setFileType(ext);
    setParsing(true);
    setProgress(10);

    try {
      const buffer = await file.arrayBuffer();
      const settings = await settingsRepository.getTenantSettings(
        session.tenantId
      );
      const defaults: ImportDefaults = {
        state: settings.defaultState || "State",
        district: settings.defaultDistrict || "District",
        constituency: settings.defaultConstituency || "Constituency",
        pollingStation: "",
        fileType: ext,
      };

      const { headers, rows } = extractSheetRowsFromBuffer(buffer, file.name);
      const mapping = inferColumnMapping(headers);
      setRawHeaders(headers);
      setRawRows(rows);
      setColumnMapping(mapping);
      setImportDefaults(defaults);
      await runChunkedMapping(rows, mapping, defaults);
    } catch (error) {
      setParsing(false);
      pushToast({
        title: "File Read Error",
        description:
          error instanceof Error ? error.message : "Unsupported file.",
        variant: "error",
      });
    }
  }

  async function handleConfirmImport() {
    if (!canImport || parsedRows.length === 0) return;
    setImporting(true);
    try {
      const validInputs = parsedRows
        .map((r) => r.mapped)
        .filter((m): m is VoterInput => Boolean(m));

      const toInsert: VoterInput[] = [];
      let duplicateFlaggedCount = 0;
      let skippedCount = parsedRows.length - validInputs.length;

      for (const item of validInputs) {
        const dups = await voterRepository.findPotentialDuplicates(
          session.tenantId,
          {
            epicId: item.epicId,
            voterName: item.voterName,
            relativeName: item.relativeName,
            boothNumber: item.boothNumber,
            serialNumber: item.serialNumber,
          }
        );
        if (dups.length > 0) {
          if (skipDuplicates) {
            skippedCount += 1;
            continue;
          } else {
            duplicateFlaggedCount += 1;
            toInsert.push({ ...item, status: "flagged_duplicate" });
            continue;
          }
        }
        toInsert.push(item);
      }

      const { inserted, skipped } = await voterRepository.bulkCreate(
        session.tenantId,
        toInsert
      );
      skippedCount += skipped;

      await reportRepository.recordImportHistory({
        tenantId: session.tenantId,
        fileName,
        fileType,
        totalRows: parsedRows.length,
        importedCount: inserted.length,
        skippedCount,
        duplicateFlaggedCount,
        importedByUserId: session.userId,
      });

      await auditRepository.record({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "voter.bulk_imported",
        entityType: "import",
        entityId: fileName,
        summary: `Imported ${inserted.length} voters from ${fileName} (${skippedCount} skipped)`,
      });

      pushToast({
        title: "Import Completed",
        description: `Imported ${inserted.length} records, skipped ${skippedCount}.`,
        variant: "success",
      });
      setParsedRows([]);
      setRawHeaders([]);
      setRawRows([]);
      setFileName("");
      setProgress(0);
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Import Failed",
        description:
          error instanceof Error ? error.message : "Could not import rows.",
        variant: "error",
      });
    } finally {
      setImporting(false);
    }
  }

  function downloadSampleTemplateCsv() {
    const sample = [
      [
        "voter_name",
        "epic_id",
        "relative_name",
        "relation_type",
        "age",
        "gender",
        "booth_number",
        "part_number",
        "serial_number",
        "village",
        "polling_station",
        "house_number",
        "mobile_number",
      ].join(","),
      [
        "Asha Devi",
        "UP01928374",
        "Ramesh Kumar",
        "spouse",
        "38",
        "female",
        "101",
        "12",
        "1",
        "Alambagh",
        "Govt Primary School",
        "14A",
        "9876543210",
      ].join(","),
    ].join("\n");
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "civicledger-voter-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportAllVotersCsv() {
    const headers = [
      "Serial",
      "Voter Name",
      "EPIC ID",
      "Relative Name",
      "Relation",
      "Age",
      "Gender",
      "Booth",
      "Part",
      "Village",
      "Polling Station",
      "House No",
      "Mobile",
      "Status",
    ];
    const lines = [
      headers.map(escapeCsvCell).join(","),
      ...voters.map((v) =>
        [
          v.serialNumber,
          v.voterName,
          v.epicId ?? "",
          v.relativeName,
          v.relationType,
          v.age ?? "",
          v.gender,
          v.boothNumber,
          v.partNumber,
          v.village,
          v.pollingStation,
          v.houseNumber,
          v.mobileNumber ?? "",
          v.status,
        ]
          .map(escapeCsvCell)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `civicledger-voters-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportAllVotersXlsx() {
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.json_to_sheet(
      voters.map((v) => ({
        Serial: sanitizeSpreadsheetValue(v.serialNumber),
        VoterName: sanitizeSpreadsheetValue(v.voterName),
        EPIC_ID: sanitizeSpreadsheetValue(v.epicId ?? ""),
        RelativeName: sanitizeSpreadsheetValue(v.relativeName),
        Relation: v.relationType,
        Age: v.age ?? "",
        Gender: v.gender,
        Booth: sanitizeSpreadsheetValue(v.boothNumber),
        Part: sanitizeSpreadsheetValue(v.partNumber),
        Village: sanitizeSpreadsheetValue(v.village),
        PollingStation: sanitizeSpreadsheetValue(v.pollingStation),
        HouseNumber: sanitizeSpreadsheetValue(v.houseNumber),
        Mobile: sanitizeSpreadsheetValue(v.mobileNumber ?? ""),
        Status: v.status,
      }))
    );
    XLSX.utils.book_append_sheet(wb, sheet, "Voters");
    XLSX.writeFile(
      wb,
      `civicledger-voters-${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  }

  async function handleKeepPrimary(group: DuplicateGroup, keepId: string) {
    const others = group.voters
      .filter((v) => v.id !== keepId)
      .map((v) => v.id);
    await Promise.all(
      others.map((id) =>
        voterRepository.update(session.tenantId, id, {
          status: "archived",
        })
      )
    );
    await voterRepository.update(session.tenantId, keepId, {
      status: "verified",
    });
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "voter.duplicate_resolved",
      entityType: "voter",
      entityId: keepId,
      summary: `Resolved duplicate group (${group.reason}): kept ${keepId}, archived ${others.length}`,
    });
    pushToast({ title: "Duplicate Group Resolved", variant: "success" });
    await loadAll();
  }

  const validCount = parsedRows.filter((r) => r.mapped).length;
  const errorCount = parsedRows.length - validCount;
  const printableVoters = printBooth.trim()
    ? voters.filter((v) => v.boothNumber === printBooth.trim())
    : voters;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Import, Export, A4 Print &amp; Deduplication
          </h1>
          <p className="text-sm text-slate-600">
            Web Worker CSV/XLSX processing, A4 electoral roll printing, and
            manual duplicate resolution.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["import", "CSV / XLSX Import"],
              ["export_print", "Export & A4 Print"],
              ["duplicates", `Duplicates (${duplicateGroups.length})`],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={tab === key ? "primary" : "outline"}
              onClick={() => setTab(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-80 rounded-none" />
      ) : tab === "import" ? (
        <div className="no-print space-y-6">
          {!canImport ? (
            <EmptyState
              icon={<ShieldAlert className="h-6 w-6 text-amber-600" />}
              title="Import Restricted to Managers & Admins"
              description="Your current role cannot perform bulk imports."
            />
          ) : (
            <Card className="p-6 space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Upload CSV or XLSX Electoral Roll
                  </h2>
                  <p className="text-xs text-slate-500">
                    Parsed off the main thread in a Web Worker with automatic
                    column mapping.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setScannerOpen(true)}
                    className="border-indigo-200 bg-indigo-50 text-[#5865F2] hover:bg-indigo-100"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Scan Camera / Photo
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={downloadSampleTemplateCsv}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Sample CSV
                  </Button>
                </div>
              </div>

              <label className="flex flex-col items-center justify-center rounded-none border-2 border-dashed border-slate-300 bg-slate-50/70 p-8 text-center cursor-pointer hover:border-[#5865F2] transition-colors">
                <Upload className="h-8 w-8 text-[#5865F2] mb-2" />
                <span className="text-sm font-semibold text-slate-900">
                  {fileName || "Choose .csv or .xlsx file"}
                </span>
                <span className="text-xs text-slate-500 mt-1">
                  Columns auto-mapped: voter_name, epic_id, relative_name,
                  booth_number, village, age, gender, serial_number
                </span>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </label>

              {(parsing || progress > 0) && (
                <ShimmerProgress
                  value={progress}
                  label={
                    parsing
                      ? "Web Worker parsing rows..."
                      : `Parsed ${parsedRows.length} rows (${validCount} valid, ${errorCount} invalid)`
                  }
                />
              )}

              {parsedRows.length > 0 && (
                <div className="space-y-4">
                  {rawHeaders.length > 0 && importDefaults && (
                    <div className="rounded-none border border-slate-200 bg-slate-50/70 p-4 space-y-2">
                      <p className="text-xs font-bold text-slate-800">
                        Column Mapping (Auto-Detected — Override if Needed)
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
                        {(
                          [
                            ["voterName", "Voter Name *"],
                            ["relativeName", "Relative Name *"],
                            ["boothNumber", "Booth # *"],
                            ["village", "Village *"],
                            ["epicId", "EPIC ID"],
                            ["age", "Age"],
                            ["gender", "Gender"],
                            ["serialNumber", "Serial #"],
                          ] as Array<[keyof VoterInput, string]>
                        ).map(([field, label]) => (
                          <div key={field}>
                            <label className="block text-[11px] font-medium text-slate-600">
                              {label}
                            </label>
                            <select
                              value={columnMapping[field] ?? ""}
                              onChange={async (ev) => {
                                const next = {
                                  ...columnMapping,
                                  [field]: ev.target.value || undefined,
                                };
                                setColumnMapping(next);
                                await runChunkedMapping(
                                  rawRows,
                                  next,
                                  importDefaults
                                );
                              }}
                              className="mt-0.5 w-full control-radius border border-slate-200 bg-white px-2 py-1 text-xs"
                            >
                              <option value="">(None / Default)</option>
                              {rawHeaders.map((h) => (
                                <option key={h} value={h}>
                                  {h}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-none border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
                    <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                      />
                      Skip duplicate EPIC / Booth+Serial rows (uncheck to import
                      as flagged_duplicate)
                    </label>
                    <Button
                      onClick={handleConfirmImport}
                      disabled={importing || validCount === 0}
                    >
                      <FileSpreadsheet className="h-4 w-4" />
                      {importing
                        ? "Importing..."
                        : `Commit ${validCount} Valid Rows`}
                    </Button>
                  </div>

                  <div className="max-h-64 overflow-auto rounded-none border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Row</th>
                          <th className="px-3 py-2">Voter Name</th>
                          <th className="px-3 py-2">EPIC ID</th>
                          <th className="px-3 py-2">Booth / Village</th>
                          <th className="px-3 py-2">Validation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsedRows.slice(0, 50).map((r) => (
                          <tr key={r.rowNumber}>
                            <td className="px-3 py-2 tabular-nums-mono">
                              #{r.rowNumber}
                            </td>
                            <td className="px-3 py-2 font-medium">
                              {r.mapped?.voterName ?? "—"}
                            </td>
                            <td className="px-3 py-2 tabular-nums-mono">
                              {r.mapped?.epicId ?? "—"}
                            </td>
                            <td className="px-3 py-2">
                              {r.mapped
                                ? `Booth ${r.mapped.boothNumber} · ${r.mapped.village}`
                                : "—"}
                            </td>
                            <td className="px-3 py-2">
                              {r.mapped ? (
                                <Badge tone="success">Ready</Badge>
                              ) : (
                                <Badge tone="danger">{r.error}</Badge>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Card>
          )}

          <Card className="p-6">
            <h2 className="text-base font-bold text-slate-900 mb-3">
              Import History
            </h2>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">
                No imports recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">File</th>
                      <th className="py-2 pr-4">Type</th>
                      <th className="py-2 pr-4">Imported</th>
                      <th className="py-2 pr-4">Skipped</th>
                      <th className="py-2">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {history.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2 pr-4 font-semibold text-slate-900">
                          {h.fileName}
                        </td>
                        <td className="py-2 pr-4 uppercase">{h.fileType}</td>
                        <td className="py-2 pr-4 tabular-nums-mono text-emerald-700 font-semibold">
                          +{h.importedCount}
                        </td>
                        <td className="py-2 pr-4 tabular-nums-mono">
                          {h.skippedCount}
                        </td>
                        <td className="py-2 tabular-nums-mono text-slate-500">
                          {new Date(h.createdAt).toLocaleString("en-IN")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : tab === "export_print" ? (
        <div className="space-y-6">
          <Card className="no-print p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                value={printBooth}
                onChange={(e) => setPrintBooth(e.target.value)}
                placeholder="Filter A4 print by Booth # (optional)"
                className="control-radius border border-slate-200 px-3 py-2 text-xs"
              />
              <span className="text-xs text-slate-500">
                {formatTabularNumber(printableVoters.length)} voter(s) ready
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportTableToPdf({
                    title: printBooth
                      ? `Booth ${printBooth} Voter Roll`
                      : "Complete Voter Roll",
                    subtitle: `${printableVoters.length} voter records`,
                    organizationName:
                      session.tenantName ?? "CivicLedger Workspace",
                    headers: [
                      "S.No",
                      "Voter Name",
                      "Relative",
                      "EPIC ID",
                      "Booth",
                      "House #",
                      "Village",
                      "Mobile",
                    ],
                    rows: printableVoters.map((v) => [
                      v.serialNumber || "—",
                      v.voterName,
                      v.relativeName,
                      v.epicId || "—",
                      v.boothNumber,
                      v.houseNumber || "—",
                      v.village,
                      v.mobileNumber || "—",
                    ]),
                  })
                }
                disabled={printableVoters.length === 0}
              >
                <Printer className="h-4 w-4" />
                Voters PDF
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => window.print()}
              >
                <Printer className="h-4 w-4" />
                Print A4 Roll
              </Button>
              {canImport && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={exportAllVotersCsv}
                    disabled={voters.length === 0}
                  >
                    <Download className="h-4 w-4" />
                    Voters CSV
                  </Button>
                  <Button
                    size="sm"
                    onClick={exportAllVotersXlsx}
                    disabled={voters.length === 0}
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    Voters Excel
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      exportRowsToExcel({
                        sheetName: "Contacts Directory",
                        fileName: `civicledger-contacts-${new Date().toISOString().slice(0, 10)}.xlsx`,
                        rows: contacts.map((c, idx) => ({
                          SNo: idx + 1,
                          Name: c.fullName,
                          Mobile: c.phone,
                          WhatsApp: c.whatsappNumber || c.phone,
                          Address: c.address,
                          Village: c.village,
                          Booth: c.boothNumber,
                          Category: c.category,
                          Notes: c.notes ?? "",
                        })),
                      })
                    }
                    disabled={contacts.length === 0}
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    Contacts Excel ({contacts.length})
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      exportTableToPdf({
                        title: "People & Contacts Directory",
                        subtitle: `${contacts.length} entries`,
                        organizationName:
                          session.tenantName ?? "CivicLedger Workspace",
                        headers: [
                          "S.No",
                          "Name",
                          "Mobile",
                          "Address",
                          "Booth",
                          "Category",
                        ],
                        rows: contacts.map((c, idx) => [
                          idx + 1,
                          c.fullName,
                          c.phone,
                          `${c.address}${c.village ? `, ${c.village}` : ""}`,
                          c.boothNumber || "—",
                          c.category,
                        ]),
                      })
                    }
                    disabled={contacts.length === 0}
                  >
                    <Printer className="h-4 w-4" />
                    Contacts PDF
                  </Button>
                </>
              )}
            </div>
          </Card>

          <Card className="p-6">
            <div className="border-b border-slate-200 pb-3 mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {session.tenantName ?? "Workspace"} — Printable A4 Voter Roll
                </h2>
                <p className="text-xs text-slate-500">
                  {printBooth ? `Booth ${printBooth}` : "All Booths"} ·{" "}
                  {formatTabularNumber(printableVoters.length)} records
                </p>
              </div>
            </div>
            {printableVoters.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No voter records match the current print selection.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-300 text-[11px] uppercase text-slate-600">
                  <tr>
                    <th className="py-2 pr-2">S.No</th>
                    <th className="py-2 pr-2">Voter Name</th>
                    <th className="py-2 pr-2">Relative</th>
                    <th className="py-2 pr-2">EPIC ID</th>
                    <th className="py-2 pr-2">Age/Gender</th>
                    <th className="py-2 pr-2">Booth</th>
                    <th className="py-2">House / Village</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {printableVoters.slice(0, 500).map((v) => (
                    <tr key={v.id} className="print-break-inside-avoid">
                      <td className="py-1.5 pr-2 tabular-nums-mono">
                        {v.serialNumber || "—"}
                      </td>
                      <td className="py-1.5 pr-2 font-semibold">
                        {v.voterName}
                      </td>
                      <td className="py-1.5 pr-2">{v.relativeName}</td>
                      <td className="py-1.5 pr-2 tabular-nums-mono">
                        {v.epicId || "—"}
                      </td>
                      <td className="py-1.5 pr-2">
                        {v.age ?? "—"} / {v.gender}
                      </td>
                      <td className="py-1.5 pr-2">{v.boothNumber}</td>
                      <td className="py-1.5">
                        {v.houseNumber ? `#${v.houseNumber}, ` : ""}
                        {v.village}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      ) : (
        <div className="no-print space-y-4">
          {duplicateGroups.length > 0 && canDedupe && (
            <div className="flex items-center justify-between rounded-none border border-amber-200 bg-amber-50 px-4 py-3 text-xs">
              <span className="font-medium text-amber-900">
                {duplicateGroups.length} duplicate group(s) found. Resolve individually below or auto-keep the highest-completeness record in each group.
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  for (const g of duplicateGroups) {
                    const sorted = [...g.voters].sort(
                      (a, b) => b.completenessScore - a.completenessScore
                    );
                    if (sorted[0]) {
                      await handleKeepPrimary(g, sorted[0].id);
                    }
                  }
                }}
              >
                <Archive className="h-3.5 w-3.5" />
                Auto-Resolve All
              </Button>
            </div>
          )}
          {duplicateGroups.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="h-6 w-6 text-emerald-600" />}
              title="No Potential Duplicates Detected"
              description="All active voter records have unique EPIC IDs, booth/serial numbers, and voter+relative identities."
            />
          ) : (
            duplicateGroups.map((group) => (
              <Card key={`${group.reason}-${group.key}`} className="p-6 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    <span className="text-sm font-bold text-slate-900">
                      {group.reason.replace(/_/g, " ").toUpperCase()}
                    </span>
                  </div>
                  <Badge tone="amber">{group.voters.length} matching records</Badge>
                </div>

                <div className="divide-y divide-slate-100 text-xs">
                  {group.voters.map((v) => (
                    <div
                      key={v.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {v.voterName} · {v.relativeName}
                        </p>
                        <p className="text-slate-500">
                          EPIC: {v.epicId || "—"} · Booth {v.boothNumber} · S.No{" "}
                          {v.serialNumber || "—"} · {v.village} · Completeness{" "}
                          {v.completenessScore}%
                        </p>
                      </div>
                      {canDedupe && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleKeepPrimary(group, v.id)}
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Keep This &amp; Archive Others
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      <VoterListScannerModal
        open={scannerOpen}
        session={session}
        onClose={() => setScannerOpen(false)}
        onImported={() => {
          loadAll().catch(() => undefined);
        }}
      />
    </div>
  );
}

export default function ImportExportWorkspace() {
  return (
    <TenantGate allowedRoles={["client_admin", "client_manager"]}>
      {(session) => <ImportExportInner session={session} />}
    </TenantGate>
  );
}
