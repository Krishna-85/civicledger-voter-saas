"use client";

import React, { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  Home,
  MessageCircle,
  Phone,
  Ticket,
} from "lucide-react";
import type { VoterOutreachStatus, VoterRecord } from "@/domain/types";
import { Badge, Button, Card } from "@/components/ui/primitives";

interface HouseGroup {
  key: string;
  boothNumber: string;
  village: string;
  houseNumber: string;
  members: VoterRecord[];
  verifiedCount: number;
  slipDeliveredCount: number;
}

export function HouseWalklistView({
  voters,
  allowEdit,
  onVerify,
  onUpdateOutreach,
  onOpenSlip,
  onEdit,
  onWhatsAppVoter,
  onWhatsAppFamily,
}: {
  voters: VoterRecord[];
  allowEdit: boolean;
  onVerify: (voter: VoterRecord) => Promise<void>;
  onUpdateOutreach: (
    voter: VoterRecord,
    next: VoterOutreachStatus
  ) => Promise<void>;
  onOpenSlip: (voter: VoterRecord) => void;
  onEdit: (voter: VoterRecord) => void;
  onWhatsAppVoter?: (voter: VoterRecord) => void;
  onWhatsAppFamily?: (members: VoterRecord[]) => void;
}) {
  const tVoters = useTranslations("voters");
  const tOutreach = useTranslations("outreach");
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const groups = useMemo<HouseGroup[]>(() => {
    const map = new Map<string, VoterRecord[]>();
    for (const v of voters) {
      const h = v.houseNumber.trim() || "No House #";
      const key = `${v.boothNumber}::${v.village.trim().toLowerCase()}::${h.toLowerCase()}`;
      const arr = map.get(key) ?? [];
      arr.push(v);
      map.set(key, arr);
    }
    return Array.from(map.entries())
      .map(([key, members]) => {
        members.sort((a, b) =>
          a.serialNumber.localeCompare(b.serialNumber, undefined, {
            numeric: true,
          })
        );
        const first = members[0]!;
        return {
          key,
          boothNumber: first.boothNumber,
          village: first.village,
          houseNumber: first.houseNumber.trim() || "No House #",
          members,
          verifiedCount: members.filter((m) => m.status === "verified").length,
          slipDeliveredCount: members.filter(
            (m) =>
              m.outreachStatus === "slip_delivered" ||
              m.outreachStatus === "contacted"
          ).length,
        };
      })
      .sort((a, b) =>
        a.houseNumber.localeCompare(b.houseNumber, undefined, { numeric: true })
      );
  }, [voters]);

  function toggleGroup(key: string) {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  return (
    <div className="space-y-3">
      {groups.map((g) => {
        const isOpen = expandedKeys[g.key] ?? groups.length <= 5;
        return (
          <Card key={g.key} className="p-0 overflow-hidden">
            <button
              type="button"
              onClick={() => toggleGroup(g.key)}
              className="w-full flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-9 w-9 items-center justify-center rounded-none bg-[#5865F2]/10 text-[#5865F2] shrink-0">
                  <Home className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {g.houseNumber === "No House #"
                      ? "No House #"
                      : `House #${g.houseNumber.replace(/^#+/, "")}`}{" "}
                    · Booth {g.boothNumber}
                  </p>
                  <p className="text-xs text-slate-500 truncate">{g.village}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="brand">{g.members.length} voters</Badge>
                <Badge
                  tone={
                    g.verifiedCount === g.members.length ? "success" : "neutral"
                  }
                >
                  {g.verifiedCount}/{g.members.length} verified
                </Badge>
                <Badge tone="amber">
                  {g.slipDeliveredCount}/{g.members.length} reached
                </Badge>
                {onWhatsAppFamily && (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onWhatsAppFamily(g.members);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.stopPropagation();
                        onWhatsAppFamily(g.members);
                      }
                    }}
                    title={tVoters("shareFamilyWhatsapp")}
                    className="inline-flex h-7 items-center gap-1 rounded-none border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                  >
                    <MessageCircle className="h-3 w-3" />
                    <span className="hidden sm:inline">WhatsApp</span>
                  </span>
                )}
                {isOpen ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
              </div>
            </button>

            {isOpen && (
              <div className="border-t border-slate-100 divide-y divide-slate-100 bg-slate-50/40">
                {g.members.map((m) => (
                  <div
                    key={m.id}
                    className="px-5 py-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="tabular-nums-mono text-xs font-bold text-slate-500">
                          #{m.serialNumber || "—"}
                        </span>
                        <span className="text-sm font-semibold text-slate-900">
                          {m.voterName}
                        </span>
                        <Badge
                          tone={m.status === "verified" ? "success" : "neutral"}
                        >
                          {m.status.replace("_", " ")}
                        </Badge>
                        <Badge
                          tone={
                            m.outreachStatus === "slip_delivered"
                              ? "success"
                              : m.outreachStatus === "assistance_needed"
                                ? "amber"
                                : "neutral"
                          }
                        >
                          {tOutreach(m.outreachStatus ?? "pending")}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {m.relationType}: {m.relativeName} ·{" "}
                        {m.epicId || "No EPIC"} · Age {m.age ?? "—"} ({m.gender})
                      </p>
                      {m.fieldNotes && (
                        <p className="text-[11px] text-amber-700 mt-0.5 font-medium">
                          Note: {m.fieldNotes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {m.mobileNumber && (
                        <a
                          href={`tel:${m.mobileNumber.replace(/[^0-9+]/g, "")}`}
                          className="inline-flex h-8 items-center gap-1 rounded-none border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Phone className="h-3.5 w-3.5 text-[#10B981]" />
                          {tVoters("call")}
                        </a>
                      )}
                      {allowEdit && m.status !== "verified" && (
                        <Button
                          size="sm"
                          variant="success"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => onVerify(m)}
                        >
                          <Check className="h-3.5 w-3.5" />
                          {tVoters("verify")}
                        </Button>
                      )}
                      {allowEdit && (
                        <select
                          aria-label={`Outreach for ${m.voterName}`}
                          value={m.outreachStatus ?? "pending"}
                          onChange={(e) =>
                            onUpdateOutreach(
                              m,
                              e.target.value as VoterOutreachStatus
                            )
                          }
                          className="h-8 rounded-none border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700"
                        >
                          <option value="pending">{tOutreach("pending")}</option>
                          <option value="contacted">
                            {tOutreach("contacted")}
                          </option>
                          <option value="slip_delivered">
                            {tOutreach("slip_delivered")}
                          </option>
                          <option value="assistance_needed">
                            {tOutreach("assistance_needed")}
                          </option>
                          <option value="shifted">{tOutreach("shifted")}</option>
                        </select>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => onOpenSlip(m)}
                      >
                        <Ticket className="h-3.5 w-3.5" />
                        {tVoters("slip")}
                      </Button>
                      {onWhatsAppVoter && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 border-emerald-200 bg-emerald-50 px-2.5 text-xs text-emerald-700 hover:bg-emerald-100"
                          onClick={() => onWhatsAppVoter(m)}
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          {tVoters("shareWhatsapp")}
                        </Button>
                      )}
                      {allowEdit && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => onEdit(m)}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
