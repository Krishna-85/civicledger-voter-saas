"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Printer,
  ShieldAlert,
} from "lucide-react";
import type { SessionPayload, VoterRecord } from "@/domain/types";
import { exportRowsToExcel, exportTableToPdf } from "@/lib/export-share";
import { formatTabularNumber } from "@/lib/utils";
import { voterRepository } from "@/repositories";
import { useToast } from "@/components/providers/AppProviders";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
} from "@/components/ui/primitives";
import { TenantGate } from "@/components/layout/TenantGate";

interface AuditIssue {
  id: string;
  issueType:
    | "duplicate_epic"
    | "duplicate_name_relative"
    | "crowded_or_blank_house"
    | "incomplete_data";
  label: string;
  voter: VoterRecord;
}

function RollAuditInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const { pushToast } = useToast();
  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [bucket, setBucket] = useState<
    "all" | AuditIssue["issueType"] | "migrants"
  >("all");

  const loadAll = useCallback(async () => {
    const all = await voterRepository.listAllByTenant(session.tenantId);
    setVoters(all);
    setLoading(false);
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    voterRepository
      .listAllByTenant(session.tenantId)
      .then((all) => {
        if (!active) return;
        setVoters(all);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId]);

  const auditReport = useMemo(() => {
    const issues: AuditIssue[] = [];

    const byEpic = new Map<string, VoterRecord[]>();
    const byNameRelBooth = new Map<string, VoterRecord[]>();
    const byHouse = new Map<string, VoterRecord[]>();

    for (const v of voters) {
      if (v.epicId?.trim()) {
        const key = v.epicId.trim().toUpperCase();
        const arr = byEpic.get(key) ?? [];
        arr.push(v);
        byEpic.set(key, arr);
      }
      const nameRelKey = `${v.boothNumber}::${v.normalizedVoterName}::${v.normalizedRelativeName}`;
      const arr2 = byNameRelBooth.get(nameRelKey) ?? [];
      arr2.push(v);
      byNameRelBooth.set(nameRelKey, arr2);

      const hKey = `${v.boothNumber}::${v.houseNumber.trim().toLowerCase()}`;
      const arr3 = byHouse.get(hKey) ?? [];
      arr3.push(v);
      byHouse.set(hKey, arr3);
    }

    for (const [epic, group] of byEpic.entries()) {
      if (group.length > 1) {
        for (const v of group) {
          issues.push({
            id: `epic_${v.id}`,
            issueType: "duplicate_epic",
            label: `Duplicate EPIC ${epic} (${group.length} rows)`,
            voter: v,
          });
        }
      }
    }

    for (const group of byNameRelBooth.values()) {
      if (group.length > 1) {
        for (const v of group) {
          issues.push({
            id: `namerel_${v.id}`,
            issueType: "duplicate_name_relative",
            label: `Same Name + Relative in Booth ${v.boothNumber}`,
            voter: v,
          });
        }
      }
    }

    for (const group of byHouse.values()) {
      const hNo = group[0]?.houseNumber.trim() ?? "";
      if (!hNo || hNo === "0" || group.length >= 15) {
        for (const v of group) {
          issues.push({
            id: `house_${v.id}`,
            issueType: "crowded_or_blank_house",
            label:
              group.length >= 15
                ? `High density House #${hNo} (${group.length} voters)`
                : "Blank or House #0 record",
            voter: v,
          });
        }
      }
    }

    for (const v of voters) {
      if (!v.epicId || !v.age) {
        issues.push({
          id: `inc_${v.id}`,
          issueType: "incomplete_data",
          label: `${!v.epicId ? "Missing EPIC" : ""}${!v.epicId && !v.age ? " & " : ""}${!v.age ? "Missing Age" : ""}`,
          voter: v,
        });
      }
    }

    const migrantsAndShifted = voters.filter(
      (v) =>
        v.outreachStatus === "outstation_migrant" ||
        v.outreachStatus === "shifted" ||
        v.outreachStatus === "deceased_unavailable"
    );

    return {
      issues,
      dupEpicCount: issues.filter((i) => i.issueType === "duplicate_epic")
        .length,
      dupNameCount: issues.filter(
        (i) => i.issueType === "duplicate_name_relative"
      ).length,
      houseAnomalyCount: issues.filter(
        (i) => i.issueType === "crowded_or_blank_house"
      ).length,
      incompleteCount: issues.filter((i) => i.issueType === "incomplete_data")
        .length,
      migrantsAndShifted,
    };
  }, [voters]);

  const displayedIssues = useMemo(() => {
    if (bucket === "all") return auditReport.issues;
    if (bucket === "migrants") return [];
    return auditReport.issues.filter((i) => i.issueType === bucket);
  }, [auditReport.issues, bucket]);

  async function handleFlagDuplicate(v: VoterRecord) {
    await voterRepository.update(session.tenantId, v.id, {
      status: "flagged_duplicate",
    });
    pushToast({ title: `Flagged ${v.voterName} as duplicate`, variant: "success" });
    await loadAll();
  }

  async function handleMarkVerified(v: VoterRecord) {
    await voterRepository.update(session.tenantId, v.id, {
      status: "verified",
    });
    pushToast({ title: `Verified ${v.voterName}`, variant: "success" });
    await loadAll();
  }

  function handleExportAuditExcel() {
    exportRowsToExcel({
      sheetName: "Roll Audit",
      fileName: "vidhan-sabha-roll-audit.xlsx",
      rows: auditReport.issues.map((i) => ({
        Issue: i.label,
        Booth: i.voter.boothNumber,
        SerialNo: i.voter.serialNumber,
        VoterName: i.voter.voterName,
        Relative: i.voter.relativeName,
        EPIC: i.voter.epicId ?? "",
        HouseNo: i.voter.houseNumber,
        Age: i.voter.age ?? "",
        Status: i.voter.status,
      })),
    });
    pushToast({ title: "Audit workbook downloaded", variant: "success" });
  }

  function handleExportAuditPdf() {
    exportTableToPdf({
      title: "Vidhan Sabha Roll Audit & BLO Cleanup Sheet",
      subtitle: `${session.tenantName ?? "Workspace"} · ${auditReport.issues.length} findings`,
      headers: ["Issue", "Booth", "S.No", "Name", "EPIC ID", "House", "Status"],
      rows: auditReport.issues.slice(0, 250).map((i) => [
        i.label,
        i.voter.boothNumber,
        i.voter.serialNumber || "—",
        i.voter.voterName,
        i.voter.epicId || "—",
        i.voter.houseNumber || "—",
        i.voter.status,
      ]),
    });
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-slate-900">
            Roll Audit &amp; Duplicate EPIC Finder
          </h1>
          <p className="text-sm text-slate-600">
            Spot duplicate EPIC IDs, possible twin registrations, missing ages, House #0 clusters, and outstation/shifted electors for BLO cleanup.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportAuditExcel}
            disabled={auditReport.issues.length === 0}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={handleExportAuditPdf}
            disabled={auditReport.issues.length === 0}
          >
            <Printer className="h-4 w-4" />
            PDF Cleanup Sheet
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Duplicate EPIC</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600">
            {formatTabularNumber(auditReport.dupEpicCount)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Same Name + Rel</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-600">
            {formatTabularNumber(auditReport.dupNameCount)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">House Anomalies</p>
          <p className="mt-1 font-mono text-2xl font-bold text-indigo-600">
            {formatTabularNumber(auditReport.houseAnomalyCount)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Missing Age / EPIC</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
            {formatTabularNumber(auditReport.incompleteCount)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Migrant / Shifted</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700">
            {formatTabularNumber(auditReport.migrantsAndShifted.length)}
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "All Audit Findings"],
            ["duplicate_epic", "Duplicate EPIC"],
            ["duplicate_name_relative", "Name + Relative Match"],
            ["crowded_or_blank_house", "House Anomalies"],
            ["incomplete_data", "Incomplete Rows"],
            ["migrants", "Outstation / Shifted / Deceased"],
          ] as const
        ).map(([k, label]) => (
          <Button
            key={k}
            size="sm"
            variant={bucket === k ? "primary" : "outline"}
            onClick={() => setBucket(k)}
          >
            {label}
          </Button>
        ))}
      </div>

      {loading ? (
        <Skeleton className="h-72 rounded-none" />
      ) : bucket === "migrants" ? (
        auditReport.migrantsAndShifted.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="h-6 w-6" />}
            title="No Outstation, Shifted, or Deceased Flags"
            description="Mark voters as Outstation Migrant, Shifted, or Deceased / Unavailable from Voter Database or Panna Family Cards."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {auditReport.migrantsAndShifted.map((v) => (
              <Card key={v.id} className="p-4 flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">
                    {v.voterName} ({v.epicId || "No EPIC"})
                  </p>
                  <p className="text-xs text-slate-500">
                    Booth {v.boothNumber} · S.No {v.serialNumber || "—"} · H#
                    {v.houseNumber || "—"}
                  </p>
                </div>
                <Badge tone="amber">
                  {(v.outreachStatus ?? "pending").replace(/_/g, " ")}
                </Badge>
              </Card>
            ))}
          </div>
        )
      ) : displayedIssues.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="h-6 w-6 text-emerald-600" />}
          title="Roll Looks Clean"
          description="No anomalies matched this audit filter."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Audit Flag</th>
                  <th className="px-4 py-3">Elector</th>
                  <th className="px-4 py-3">Booth · S.No · House</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedIssues.slice(0, 150).map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          item.issueType === "duplicate_epic"
                            ? "danger"
                            : "amber"
                        }
                      >
                        <AlertTriangle className="h-3 w-3" />
                        {item.label}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {item.voter.voterName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {item.voter.relativeName} ·{" "}
                        {item.voter.epicId || "No EPIC"}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600">
                      B{item.voter.boothNumber} · #{item.voter.serialNumber || "—"} · H#
                      {item.voter.houseNumber || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          item.voter.status === "flagged_duplicate"
                            ? "danger"
                            : item.voter.status === "verified"
                              ? "success"
                              : "neutral"
                        }
                      >
                        {item.voter.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        {item.voter.status !== "flagged_duplicate" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleFlagDuplicate(item.voter)}
                          >
                            Flag Dup
                          </Button>
                        )}
                        {item.voter.status !== "verified" && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleMarkVerified(item.voter)}
                          >
                            Verify
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

export default function RollAuditView() {
  return (
    <TenantGate requiredPermission="roll_audit">
      {(session) => <RollAuditInner session={session} />}
    </TenantGate>
  );
}
