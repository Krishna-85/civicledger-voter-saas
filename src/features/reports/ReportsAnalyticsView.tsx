"use client";

import React, { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  MessageCircle,
  Printer,
} from "lucide-react";
import type {
  BoothRecord,
  SessionPayload,
  SurveyRecord,
  SurveyResponseRecord,
  VoterRecord,
} from "@/domain/types";
import { canImportExport } from "@/lib/auth/rbac";
import { openWhatsAppShare } from "@/lib/export-share";
import {
  escapeCsvCell,
  sanitizeSpreadsheetValue,
} from "@/lib/security/sanitize";
import { boothRepository } from "@/repositories";
import { surveyRepository } from "@/repositories";
import { voterRepository } from "@/repositories";
import { formatTabularNumber } from "@/lib/utils";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
} from "@/components/ui/primitives";
import { TenantGate } from "@/components/layout/TenantGate";
import { computeFullTenantReport } from "@/features/reports/report-calc";

function ReportsAnalyticsInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const canExport = canImportExport(session.role);
  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [booths, setBooths] = useState<BoothRecord[]>([]);
  const [surveys, setSurveys] = useState<SurveyRecord[]>([]);
  const [responses, setResponses] = useState<SurveyResponseRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      voterRepository.listAllByTenant(session.tenantId),
      boothRepository.listByTenant(session.tenantId),
      surveyRepository.listByTenant(session.tenantId),
      surveyRepository.listAllResponsesByTenant(session.tenantId),
    ])
      .then(([v, b, s, r]) => {
        if (!active) return;
        setVoters(v);
        setBooths(b);
        setSurveys(s);
        setResponses(r);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId]);

  const report = useMemo(
    () => computeFullTenantReport({ voters, booths, surveys, responses }),
    [voters, booths, surveys, responses]
  );

  function exportSummaryCsv() {
    const lines: string[] = [
      ["Booth Number", "Booth Name", "Village", "Total Voters", "Verified", "Verified %"]
        .map(escapeCsvCell)
        .join(","),
      ...report.boothCoverage.map((b) =>
        [
          b.boothNumber,
          b.boothName,
          b.village,
          b.total,
          b.verified,
          `${b.verifiedPercent}%`,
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
    a.download = `civicledger-booth-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportSummaryXlsx() {
    const wb = XLSX.utils.book_new();
    const boothSheet = XLSX.utils.json_to_sheet(
      report.boothCoverage.map((b) => ({
        BoothNumber: sanitizeSpreadsheetValue(b.boothNumber),
        BoothName: sanitizeSpreadsheetValue(b.boothName),
        Village: sanitizeSpreadsheetValue(b.village),
        TotalVoters: b.total,
        VerifiedVoters: b.verified,
        VerifiedPercent: `${b.verifiedPercent}%`,
      }))
    );
    const demoSheet = XLSX.utils.json_to_sheet([
      ...report.genderBreakdown.map((g) => ({
        Category: "Gender",
        Bucket: sanitizeSpreadsheetValue(g.label),
        Count: g.count,
        Percent: `${g.percent}%`,
      })),
      ...report.ageBreakdown.map((a) => ({
        Category: "Age Band",
        Bucket: sanitizeSpreadsheetValue(a.label),
        Count: a.count,
        Percent: `${a.percent}%`,
      })),
    ]);
    const villageSheet = XLSX.utils.json_to_sheet(
      report.villageDistribution.map((v) => ({
        Village: sanitizeSpreadsheetValue(v.label),
        Voters: v.count,
        SharePercent: `${v.percent}%`,
      }))
    );
    const qualitySheet = XLSX.utils.json_to_sheet([
      { Metric: "Missing EPIC ID", Count: report.qualityGaps.missingEpic },
      { Metric: "Missing Age", Count: report.qualityGaps.missingAge },
      { Metric: "Missing Mobile", Count: report.qualityGaps.missingMobile },
      {
        Metric: "Flagged Duplicates",
        Count: report.qualityGaps.flaggedDuplicates,
      },
    ]);
    XLSX.utils.book_append_sheet(wb, boothSheet, "Booth Coverage");
    XLSX.utils.book_append_sheet(wb, demoSheet, "Demographics");
    XLSX.utils.book_append_sheet(wb, villageSheet, "Villages");
    XLSX.utils.book_append_sheet(wb, qualitySheet, "Data Quality");
    XLSX.writeFile(
      wb,
      `civicledger-analytics-${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  }

  function shareReportWhatsapp() {
    const topBooths = report.boothCoverage
      .slice(0, 8)
      .map(
        (b) =>
          `• Booth ${b.boothNumber} (${b.boothName}): ${b.verified}/${b.total} verified (${b.verifiedPercent}%)`
      )
      .join("\n");
    const msg = [
      `*${session.tenantName ?? "CivicLedger"} — Field Summary Report*`,
      `Total Voters: ${report.totalVoters} | Verified: ${report.verifiedVoters}`,
      `Total Booths: ${report.boothCoverage.length} | Surveys: ${surveys.length}`,
      topBooths ? `\n*Top Booth Coverage:*\n${topBooths}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    openWhatsAppShare(msg);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Analytics &amp; Reporting
          </h1>
          <p className="text-sm text-slate-600">
            Demographic, booth coverage, and survey completion reports computed
            from local IndexedDB.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="success"
            onClick={shareReportWhatsapp}
            disabled={report.totalVoters === 0}
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp Summary
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print / Save PDF
          </Button>
          {canExport && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={exportSummaryCsv}
                disabled={report.boothCoverage.length === 0}
              >
                <Download className="h-4 w-4" />
                Export CSV
              </Button>
              <Button
                size="sm"
                onClick={exportSummaryXlsx}
                disabled={report.boothCoverage.length === 0}
              >
                <FileSpreadsheet className="h-4 w-4" />
                Export XLSX
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print:block border-b border-slate-300 pb-3 mb-4">
        <h1 className="text-xl font-bold">
          {session.tenantName ?? "CivicLedger"} — Electoral Analytics Report
        </h1>
        <p className="text-xs text-slate-600">
          Generated {new Date().toLocaleString("en-IN")}
        </p>
      </div>

      {loading ? (
        <Skeleton className="h-96 rounded-none" />
      ) : report.totalVoters === 0 && report.boothCoverage.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-6 w-6" />}
          title="No Operational Data Yet"
          description="Add voters or import a voter roll to generate demographic, booth, and completeness reports."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="p-6">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                Total Stored Voters
              </p>
              <p className="mt-1 tabular-nums-mono text-3xl font-bold text-slate-900">
                {formatTabularNumber(report.totalVoters)}
              </p>
            </Card>
            <Card className="p-6">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                Verified Records
              </p>
              <p className="mt-1 tabular-nums-mono text-3xl font-bold text-emerald-700">
                {formatTabularNumber(report.verifiedVoters)}
              </p>
            </Card>
            <Card className="p-6">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                Avg Completeness Score
              </p>
              <p className="mt-1 tabular-nums-mono text-3xl font-bold text-[#5865F2]">
                {report.averageCompleteness}%
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="p-6">
              <h2 className="text-base font-bold text-slate-900 mb-4">
                Age Distribution
              </h2>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={report.ageBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#5865F2" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">
                Gender &amp; Verification Breakdown
              </h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                {report.genderBreakdown.map((g) => (
                  <div
                    key={g.label}
                    className="rounded-none border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between"
                  >
                    <span className="capitalize font-medium text-slate-700">
                      {g.label}
                    </span>
                    <span className="tabular-nums-mono font-bold text-slate-900">
                      {formatTabularNumber(g.count)} ({g.percent}%)
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-100 pt-3 grid grid-cols-2 gap-3 text-xs">
                {report.statusBreakdown.map((s) => (
                  <div
                    key={s.label}
                    className="rounded-none border border-slate-200 p-3 flex items-center justify-between"
                  >
                    <span className="capitalize text-slate-600">
                      {s.label.replace("_", " ")}
                    </span>
                    <Badge tone={s.label === "verified" ? "success" : "neutral"}>
                      {formatTabularNumber(s.count)}
                    </Badge>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card className="p-6">
            <h2 className="text-base font-bold text-slate-900 mb-4">
              Booth-Wise Coverage Table
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Booth</th>
                    <th className="py-2 pr-4">Name</th>
                    <th className="py-2 pr-4">Village</th>
                    <th className="py-2 pr-4">Total Voters</th>
                    <th className="py-2 pr-4">Verified</th>
                    <th className="py-2">Coverage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.boothCoverage.map((b) => (
                    <tr key={b.boothNumber}>
                      <td className="py-2.5 pr-4 font-bold text-slate-900">
                        Booth {b.boothNumber}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-700">
                        {b.boothName}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">{b.village}</td>
                      <td className="py-2.5 pr-4 tabular-nums-mono font-semibold">
                        {formatTabularNumber(b.total)}
                      </td>
                      <td className="py-2.5 pr-4 tabular-nums-mono text-emerald-700 font-semibold">
                        {formatTabularNumber(b.verified)}
                      </td>
                      <td className="py-2.5 tabular-nums-mono">
                        {b.verifiedPercent}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="p-6 space-y-3">
              <h2 className="text-base font-bold text-slate-900">
                Data Quality Gap Analysis
              </h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-none border border-amber-200 bg-amber-50/70 p-3">
                  <p className="text-amber-800">Missing EPIC ID</p>
                  <p className="mt-1 tabular-nums-mono text-xl font-bold text-amber-900">
                    {formatTabularNumber(report.qualityGaps.missingEpic)}
                  </p>
                </div>
                <div className="rounded-none border border-slate-200 bg-slate-50 p-3">
                  <p className="text-slate-600">Missing Age</p>
                  <p className="mt-1 tabular-nums-mono text-xl font-bold text-slate-900">
                    {formatTabularNumber(report.qualityGaps.missingAge)}
                  </p>
                </div>
                <div className="rounded-none border border-slate-200 bg-slate-50 p-3">
                  <p className="text-slate-600">Missing Mobile</p>
                  <p className="mt-1 tabular-nums-mono text-xl font-bold text-slate-900">
                    {formatTabularNumber(report.qualityGaps.missingMobile)}
                  </p>
                </div>
                <div className="rounded-none border border-red-200 bg-red-50/70 p-3">
                  <p className="text-red-800">Flagged Duplicates</p>
                  <p className="mt-1 tabular-nums-mono text-xl font-bold text-red-900">
                    {formatTabularNumber(report.qualityGaps.flaggedDuplicates)}
                  </p>
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-3">
              <h2 className="text-base font-bold text-slate-900">
                Top Villages / Localities
              </h2>
              {report.villageDistribution.length === 0 ? (
                <p className="text-xs text-slate-500">No village data yet.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                  {report.villageDistribution.slice(0, 15).map((v) => (
                    <div
                      key={v.label}
                      className="flex items-center justify-between rounded-none border border-slate-100 px-3 py-2"
                    >
                      <span className="font-medium text-slate-800">
                        {v.label}
                      </span>
                      <span className="tabular-nums-mono font-bold text-slate-900">
                        {formatTabularNumber(v.count)} ({v.percent}%)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

export default function ReportsAnalyticsView() {
  return (
    <TenantGate requiredPermission="reports_view">
      {(session) => <ReportsAnalyticsInner session={session} />}
    </TenantGate>
  );
}
