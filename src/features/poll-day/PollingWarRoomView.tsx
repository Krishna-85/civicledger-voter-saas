"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Accessibility,
  AlertTriangle,
  CheckCircle2,
  MessageCircle,
  Radio,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import type { SessionPayload, VoterRecord } from "@/domain/types";
import { buildVoterSlipMessage, openWhatsAppShare } from "@/lib/export-share";
import { matchesSmartQuery } from "@/lib/search/phonetic";
import { formatTabularNumber } from "@/lib/utils";
import { voterRepository } from "@/repositories";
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

function PollingWarRoomInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const { pushToast } = useToast();
  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedBooth, setSelectedBooth] = useState<string>("all");
  const [tab, setTab] = useState<"tapoff" | "unvoted" | "assistance">("tapoff");
  const [quickFilter, setQuickFilter] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadVoters = useCallback(async () => {
    const all = await voterRepository.listAllByTenant(session.tenantId);
    setVoters(all);
    setSelectedBooth((prev) => {
      if (prev !== "all") return prev;
      const firstBooth = all[0]?.boothNumber;
      return firstBooth ?? "all";
    });
    setLoading(false);
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    voterRepository
      .listAllByTenant(session.tenantId)
      .then((all) => {
        if (!active) return;
        setVoters(all);
        setSelectedBooth((prev) => {
          if (prev !== "all") return prev;
          return all[0]?.boothNumber ?? "all";
        });
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId]);

  const boothSummaries = useMemo(() => {
    const map = new Map<
      string,
      { boothNumber: string; total: number; voted: number; assistance: number }
    >();
    for (const v of voters) {
      if (v.outreachStatus === "deceased_unavailable") continue;
      const cur = map.get(v.boothNumber) ?? {
        boothNumber: v.boothNumber,
        total: 0,
        voted: 0,
        assistance: 0,
      };
      cur.total += 1;
      if (v.votedOnPollDay) cur.voted += 1;
      if (
        v.assistanceRequested ||
        v.outreachStatus === "assistance_needed"
      ) {
        cur.assistance += 1;
      }
      map.set(v.boothNumber, cur);
    }
    return Array.from(map.values())
      .map((b) => ({
        ...b,
        pct: b.total > 0 ? Math.round((b.voted / b.total) * 100) : 0,
      }))
      .sort((a, b) =>
        a.boothNumber.localeCompare(b.boothNumber, undefined, { numeric: true })
      );
  }, [voters]);

  const stats = useMemo(() => {
    const activeVoters = voters.filter(
      (v) => v.outreachStatus !== "deceased_unavailable"
    );
    const voted = activeVoters.filter((v) => v.votedOnPollDay).length;
    const assistance = activeVoters.filter(
      (v) =>
        !v.votedOnPollDay &&
        (v.assistanceRequested || v.outreachStatus === "assistance_needed")
    ).length;
    const pct =
      activeVoters.length > 0
        ? Math.round((voted / activeVoters.length) * 100)
        : 0;
    const lowTurnoutBooths = boothSummaries.filter(
      (b) => b.total >= 5 && b.pct < 35
    );
    return {
      total: activeVoters.length,
      voted,
      remaining: Math.max(0, activeVoters.length - voted),
      assistance,
      pct,
      lowTurnoutBooths,
    };
  }, [voters, boothSummaries]);

  const boothVoters = useMemo(() => {
    return voters
      .filter((v) => {
        if (v.outreachStatus === "deceased_unavailable") return false;
        if (selectedBooth !== "all" && v.boothNumber !== selectedBooth) {
          return false;
        }
        if (
          quickFilter.trim() &&
          !matchesSmartQuery(
            [v.serialNumber, v.voterName, v.epicId, v.houseNumber],
            quickFilter
          )
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const na = Number(a.serialNumber);
        const nb = Number(b.serialNumber);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return a.voterName.localeCompare(b.voterName);
      });
  }, [voters, selectedBooth, quickFilter]);

  const unvotedVoters = useMemo(
    () =>
      boothVoters.filter(
        (v) => !v.votedOnPollDay && v.outreachStatus !== "outstation_migrant"
      ),
    [boothVoters]
  );

  const assistanceQueue = useMemo(
    () =>
      voters.filter(
        (v) =>
          !v.votedOnPollDay &&
          (v.assistanceRequested || v.outreachStatus === "assistance_needed")
      ),
    [voters]
  );

  async function toggleVoted(v: VoterRecord) {
    const next = !v.votedOnPollDay;
    setBusyId(v.id);
    setVoters((prev) =>
      prev.map((item) =>
        item.id === v.id
          ? {
              ...item,
              votedOnPollDay: next,
              votedAt: next ? new Date().toISOString() : undefined,
            }
          : item
      )
    );
    try {
      await voterRepository.update(session.tenantId, v.id, {
        votedOnPollDay: next,
      });
    } catch (error) {
      pushToast({
        title: "Update Failed",
        description: error instanceof Error ? error.message : "Could not save",
        variant: "error",
      });
      await loadVoters();
    } finally {
      setBusyId(null);
    }
  }

  async function toggleAssistance(v: VoterRecord) {
    const next = !v.assistanceRequested;
    await voterRepository.update(session.tenantId, v.id, {
      assistanceRequested: next,
      outreachStatus: next ? "assistance_needed" : "pending",
    });
    pushToast({
      title: next
        ? `Pickup / assistance requested for ${v.voterName}`
        : `Cleared assistance flag for ${v.voterName}`,
      variant: "success",
    });
    await loadVoters();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-slate-900">
            Polling-Day Live War Room &amp; S.No Tap-Off
          </h1>
          <p className="text-sm text-slate-600">
            1-tap serial grid for booth agents, real-time constituency turnout %, and senior/Divyang pickup coordination.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => void loadVoters()}>
          <RefreshCw className="h-4 w-4" />
          Refresh Live Counts
        </Button>
      </div>

      {/* Turnout Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Votes Cast Today
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600">
            {formatTabularNumber(stats.voted)}{" "}
            <span className="text-sm text-slate-500">({stats.pct}%)</span>
          </p>
          <div className="mt-2">
            <ShimmerProgress value={stats.pct} />
          </div>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Active Electors
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
            {formatTabularNumber(stats.total)}
          </p>
          <p className="text-xs text-slate-500">Across {boothSummaries.length} booths</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Pending Turnout
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-600">
            {formatTabularNumber(stats.remaining)}
          </p>
          <p className="text-xs text-slate-500">Remaining follow-up</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">
            Pickup / Mobility Queue
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-indigo-600">
            {formatTabularNumber(stats.assistance)}
          </p>
          <p className="text-xs text-slate-500">Senior citizens &amp; PwD</p>
        </Card>
      </div>

      {/* Low Turnout Alert Banner */}
      {stats.lowTurnoutBooths.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/70 p-4 flex flex-wrap items-center gap-3 text-xs text-amber-950">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          <span>
            <strong>Low-Turnout Alert (&lt;35%):</strong>{" "}
            {stats.lowTurnoutBooths
              .map((b) => `Booth ${b.boothNumber} (${b.pct}%)`)
              .join(", ")}
          </span>
        </Card>
      )}

      {/* Booth Live Meter Strip */}
      {boothSummaries.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {boothSummaries.map((b) => (
            <button
              key={b.boothNumber}
              type="button"
              onClick={() => setSelectedBooth(b.boothNumber)}
              className={`rounded-none border p-3 text-left transition ${
                selectedBooth === b.boothNumber
                  ? "border-[#5865F2] bg-[#5865F2]/8 shadow-xs"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span>Booth {b.boothNumber}</span>
                <span className="font-mono text-[#5865F2]">{b.pct}%</span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-slate-500">
                {b.voted}/{b.total} voted
              </p>
            </button>
          ))}
        </div>
      )}

      {/* Navigation Tabs + Quick Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={tab === "tapoff" ? "primary" : "outline"}
            onClick={() => setTab("tapoff")}
          >
            <Radio className="h-4 w-4" />
            1-Tap S.No Grid ({boothVoters.length})
          </Button>
          <Button
            size="sm"
            variant={tab === "unvoted" ? "primary" : "outline"}
            onClick={() => setTab("unvoted")}
          >
            <Users className="h-4 w-4" />
            Not Yet Voted ({unvotedVoters.length})
          </Button>
          <Button
            size="sm"
            variant={tab === "assistance" ? "primary" : "outline"}
            onClick={() => setTab("assistance")}
          >
            <Accessibility className="h-4 w-4" />
            Mobility Queue ({assistanceQueue.length})
          </Button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={quickFilter}
            onChange={(e) => setQuickFilter(e.target.value)}
            placeholder="Filter S.No, name, EPIC..."
            className="w-full control-radius border border-slate-200 bg-white pl-9 pr-3 py-1.5 text-sm"
          />
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-72 rounded-none" />
      ) : tab === "tapoff" ? (
        boothVoters.length === 0 ? (
          <EmptyState
            icon={<Radio className="h-6 w-6" />}
            title="No Voters in Selected Booth"
            description="Choose another booth or add voters first."
          />
        ) : (
          <Card className="p-4">
            <p className="mb-3 text-xs text-slate-500">
              Tap any voter tile once as they cast their vote. Green = Voted Today.
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
              {boothVoters.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  disabled={busyId === v.id}
                  onClick={() => void toggleVoted(v)}
                  className={`rounded-none border p-2.5 text-left transition cursor-pointer ${
                    v.votedOnPollDay
                      ? "border-emerald-500 bg-emerald-50 text-emerald-950 shadow-xs"
                      : "border-slate-200 bg-white hover:border-[#5865F2]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold">
                      #{v.serialNumber || "—"}
                    </span>
                    {v.votedOnPollDay && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs font-semibold">
                    {v.voterName}
                  </p>
                  <p className="truncate text-[10px] text-slate-500">
                    B{v.boothNumber} · H#{v.houseNumber || "—"}
                  </p>
                </button>
              ))}
            </div>
          </Card>
        )
      ) : tab === "unvoted" ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {unvotedVoters.map((v) => (
            <Card key={v.id} className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 truncate">
                  #{v.serialNumber || "—"} {v.voterName}
                </p>
                <p className="text-xs text-slate-500">
                  Booth {v.boothNumber} · House {v.houseNumber || "—"} ·{" "}
                  {v.mobileNumber || "No phone"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void toggleAssistance(v)}
                >
                  <Accessibility className="h-3.5 w-3.5" />
                  Pickup
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    openWhatsAppShare(
                      buildVoterSlipMessage(
                        v,
                        session.tenantName ?? "Booth Desk"
                      ),
                      v.mobileNumber
                    )
                  }
                >
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                </Button>
                <Button size="sm" onClick={() => void toggleVoted(v)}>
                  Mark Voted
                </Button>
              </div>
            </Card>
          ))}
        </div>
      ) : assistanceQueue.length === 0 ? (
        <EmptyState
          icon={<Accessibility className="h-6 w-6" />}
          title="No Mobility Assistance Requests"
          description="Use the 'Pickup' button in the Not Yet Voted list when a senior citizen or Divyang voter needs transport."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {assistanceQueue.map((v) => (
            <Card
              key={v.id}
              className="border-indigo-200 bg-indigo-50/30 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-slate-900">{v.voterName}</p>
                  <Badge tone="amber">Needs Pickup</Badge>
                </div>
                <p className="text-xs text-slate-600">
                  Booth {v.boothNumber} · House {v.houseNumber || "—"} ·{" "}
                  {v.village} {v.mobileNumber ? `· ${v.mobileNumber}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void toggleAssistance(v)}
                >
                  Clear
                </Button>
                <Button size="sm" onClick={() => void toggleVoted(v)}>
                  Voted
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PollingWarRoomView() {
  return (
    <TenantGate requiredPermission="polling_war_room">
      {(session) => <PollingWarRoomInner session={session} />}
    </TenantGate>
  );
}
