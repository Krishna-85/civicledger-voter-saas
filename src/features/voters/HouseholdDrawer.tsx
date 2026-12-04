"use client";

import React, { useEffect, useState } from "react";
import {
  FileSpreadsheet,
  Home,
  MessageCircle,
  Printer,
  Users,
  X,
} from "lucide-react";
import type { VoterRecord } from "@/domain/types";
import {
  buildFamilySlipsMessage,
  exportRowsToExcel,
  exportTableToPdf,
  openWhatsAppShare,
} from "@/lib/export-share";
import { voterRepository } from "@/repositories";
import { Badge, Button, Skeleton } from "@/components/ui/primitives";

export function HouseholdDrawer({
  anchorVoter,
  tenantId,
  organizationName = "CivicLedger Workspace",
  onClose,
  onSelectVoter,
}: {
  anchorVoter: VoterRecord | null;
  tenantId: string;
  organizationName?: string;
  onClose: () => void;
  onSelectVoter: (voter: VoterRecord) => void;
}) {
  const [members, setMembers] = useState<VoterRecord[]>([]);
  const [loadedForId, setLoadedForId] = useState<string | null>(null);

  const hasHouse = Boolean(anchorVoter && anchorVoter.houseNumber.trim());
  const loading = Boolean(anchorVoter && hasHouse && loadedForId !== anchorVoter.id);

  useEffect(() => {
    if (!anchorVoter || !anchorVoter.houseNumber.trim()) {
      return;
    }
    let active = true;
    voterRepository
      .listHouseholdMembers(
        tenantId,
        anchorVoter.boothNumber,
        anchorVoter.houseNumber
      )
      .then((list) => {
        if (active) {
          setMembers(list);
          setLoadedForId(anchorVoter.id);
        }
      })
      .catch(() => {
        if (active) setLoadedForId(anchorVoter.id);
      });
    return () => {
      active = false;
    };
  }, [anchorVoter, tenantId]);

  if (!anchorVoter) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 flex h-full w-full max-w-md flex-col bg-white shadow-2xl border-l border-slate-200 p-6 space-y-5">
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-none bg-[#5865F2]/10 text-[#5865F2]">
              <Home className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Household Members
              </h2>
              <p className="text-xs text-slate-500">
                House #{anchorVoter.houseNumber || "—"} · Booth{" "}
                {anchorVoter.boothNumber} · {anchorVoter.village}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-none p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {loading ? (
          <Skeleton className="h-48 rounded-none" />
        ) : !hasHouse ? (
          <div className="rounded-none border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-600">
            This voter record has no House Number yet. Add a house number to
            group family &amp; household members automatically.
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="success"
                onClick={() =>
                  openWhatsAppShare(
                    buildFamilySlipsMessage(members, organizationName),
                    anchorVoter.mobileNumber
                  )
                }
                disabled={members.length === 0}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp Family
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportTableToPdf({
                    title: `Household #${anchorVoter.houseNumber} — Booth ${anchorVoter.boothNumber}`,
                    subtitle: `${anchorVoter.village} · ${anchorVoter.pollingStation}`,
                    organizationName,
                    headers: ["S.No", "Name", "Relation", "EPIC ID", "Age/Gender", "Phone"],
                    rows: members.map((m) => [
                      m.serialNumber || "—",
                      m.voterName,
                      `${m.relationType}: ${m.relativeName}`,
                      m.epicId || "—",
                      `${m.age ?? "—"} / ${m.gender}`,
                      m.mobileNumber || "—",
                    ]),
                  })
                }
                disabled={members.length === 0}
              >
                <Printer className="h-3.5 w-3.5" />
                PDF
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportRowsToExcel({
                    sheetName: `House ${anchorVoter.houseNumber}`,
                    fileName: `household-${anchorVoter.boothNumber}-${anchorVoter.houseNumber}.xlsx`,
                    rows: members.map((m) => ({
                      Serial: m.serialNumber,
                      Name: m.voterName,
                      Relative: m.relativeName,
                      EPIC: m.epicId ?? "",
                      Booth: m.boothNumber,
                      House: m.houseNumber,
                      Mobile: m.mobileNumber ?? "",
                    })),
                  })
                }
                disabled={members.length === 0}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Excel
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-2.5">
              <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[#5865F2]" />
                {members.length} registered voter(s) at House #
                {anchorVoter.houseNumber}
              </p>
              {members.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectVoter(m)}
                  className="w-full text-left rounded-none border border-slate-200 p-3.5 hover:border-[#5865F2] hover:bg-slate-50/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900">
                      {m.voterName}
                    </p>
                    <Badge tone={m.status === "verified" ? "success" : "neutral"}>
                      {m.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {m.relationType}: {m.relativeName} · Age {m.age ?? "—"} (
                    {m.gender})
                  </p>
                  <p className="mt-0.5 tabular-nums-mono text-[11px] text-slate-500">
                    S.No {m.serialNumber || "—"} · EPIC {m.epicId || "—"}
                  </p>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
