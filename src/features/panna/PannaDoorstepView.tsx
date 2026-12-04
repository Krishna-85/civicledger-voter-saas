"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpenCheck,
  CheckCircle2,
  Download,
  Home,
  MessageCircle,
  Plane,
  Plus,
  Scissors,
  Trash2,
  UserCheck,
  WifiOff,
} from "lucide-react";
import type {
  PannaAssignmentRecord,
  SessionPayload,
  VoterOutreachStatus,
  VoterRecord,
  WorkerRecord,
} from "@/domain/types";
import { canManageWorkers, hasWorkerPermission } from "@/lib/auth/rbac";
import {
  loadOfflineBoothPack,
  saveOfflineBoothPack,
} from "@/lib/db/offline-cache";
import { buildFamilySlipsMessage, openWhatsAppShare } from "@/lib/export-share";
import { formatTabularNumber } from "@/lib/utils";
import {
  auditRepository,
  contactRepository,
  pannaRepository,
  voterRepository,
  workerRepository,
} from "@/repositories";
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

interface HouseholdGroup {
  houseKey: string;
  boothNumber: string;
  houseNumber: string;
  village: string;
  members: VoterRecord[];
  minSerial: number;
  maxSerial: number;
}

function groupVotersByHouse(voters: VoterRecord[]): HouseholdGroup[] {
  const groups = new Map<string, VoterRecord[]>();
  for (const v of voters) {
    const houseLabel = v.houseNumber.trim() || `SNo-${v.serialNumber || v.id.slice(0, 6)}`;
    const key = `${v.boothNumber}::${houseLabel.toLowerCase()}`;
    const bucket = groups.get(key) ?? [];
    bucket.push(v);
    groups.set(key, bucket);
  }

  return Array.from(groups.entries())
    .map(([houseKey, members]) => {
      const sorted = [...members].sort((a, b) => {
        const na = Number(a.serialNumber);
        const nb = Number(b.serialNumber);
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return a.voterName.localeCompare(b.voterName);
      });
      const serials = sorted
        .map((m) => Number(m.serialNumber))
        .filter((n) => !Number.isNaN(n) && n > 0);
      return {
        houseKey,
        boothNumber: sorted[0]!.boothNumber,
        houseNumber: sorted[0]!.houseNumber.trim() || "—",
        village: sorted[0]!.village,
        members: sorted,
        minSerial: serials.length > 0 ? Math.min(...serials) : 0,
        maxSerial: serials.length > 0 ? Math.max(...serials) : 0,
      };
    })
    .sort((a, b) => a.minSerial - b.minSerial || a.houseNumber.localeCompare(b.houseNumber));
}

function PannaDoorstepInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const { pushToast } = useToast();
  const isManager = canManageWorkers(session.role);
  const canOffline = hasWorkerPermission(session, "offline_pack");

  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [assignments, setAssignments] = useState<PannaAssignmentRecord[]>([]);
  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineFallbackUsed, setOfflineFallbackUsed] = useState(false);

  const [selectedBooth, setSelectedBooth] = useState<string>("all");
  const [selectedPannaId, setSelectedPannaId] = useState<string>("all");
  const [sliceBatchSize, setSliceBatchSize] = useState<string>("30");
  const [selectedWorkerEmails, setSelectedWorkerEmails] = useState<string[]>([]);
  const [slicing, setSlicing] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [v, p, w] = await Promise.all([
        voterRepository.listAllByTenant(session.tenantId),
        pannaRepository
          .listByTenant(
            session.tenantId,
            session.role === "field_worker" ? session.email : undefined
          )
          .catch(() => []),
        isManager
          ? workerRepository.listByTenant(session.tenantId).catch(() => [])
          : Promise.resolve([]),
      ]);
      setVoters(v);
      setAssignments(p);
      setWorkers(w);
      setOfflineFallbackUsed(false);
    } catch {
      const cached =
        selectedBooth !== "all"
          ? loadOfflineBoothPack(session.tenantId, selectedBooth)
          : null;
      if (cached) {
        setVoters(cached.voters);
        setOfflineFallbackUsed(true);
      }
    } finally {
      setLoading(false);
    }
  }, [session.tenantId, session.role, session.email, isManager, selectedBooth]);

  useEffect(() => {
    let active = true;
    Promise.all([
      voterRepository.listAllByTenant(session.tenantId),
      pannaRepository
        .listByTenant(
          session.tenantId,
          session.role === "field_worker" ? session.email : undefined
        )
        .catch(() => []),
      isManager
        ? workerRepository.listByTenant(session.tenantId).catch(() => [])
        : Promise.resolve([]),
    ])
      .then(([v, p, w]) => {
        if (!active) return;
        setVoters(v);
        setAssignments(p);
        setWorkers(w);
        setOfflineFallbackUsed(false);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        const cached =
          selectedBooth !== "all"
            ? loadOfflineBoothPack(session.tenantId, selectedBooth)
            : null;
        if (cached) {
          setVoters(cached.voters);
          setOfflineFallbackUsed(true);
        }
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId, session.role, session.email, isManager, selectedBooth]);

  const boothOptions = useMemo(() => {
    return Array.from(new Set(voters.map((v) => v.boothNumber).filter(Boolean))).sort(
      (a, b) => a.localeCompare(b, undefined, { numeric: true })
    );
  }, [voters]);

  const activePanna = useMemo(
    () => assignments.find((a) => a.id === selectedPannaId) ?? null,
    [assignments, selectedPannaId]
  );

  const visibleVoters = useMemo(() => {
    return voters.filter((v) => {
      if (activePanna) {
        if (v.boothNumber !== activePanna.boothNumber) return false;
        const sn = Number(v.serialNumber);
        if (!Number.isNaN(sn) && sn > 0) {
          return sn >= activePanna.serialFrom && sn <= activePanna.serialTo;
        }
        return true;
      }
      if (selectedBooth !== "all" && v.boothNumber !== selectedBooth) {
        return false;
      }
      return true;
    });
  }, [voters, activePanna, selectedBooth]);

  const houses = useMemo(() => groupVotersByHouse(visibleVoters), [visibleVoters]);

  async function handleAutoSliceBooth() {
    if (selectedBooth === "all") {
      pushToast({ title: "Select a specific booth first", variant: "error" });
      return;
    }
    const targetWorkers = workers.filter((w) =>
      selectedWorkerEmails.includes(w.email)
    );
    if (targetWorkers.length === 0) {
      pushToast({
        title: "Select at least one worker to assign Pannas",
        variant: "error",
      });
      return;
    }

    const boothVoters = voters.filter((v) => v.boothNumber === selectedBooth);
    const serials = boothVoters
      .map((v) => Number(v.serialNumber))
      .filter((n) => !Number.isNaN(n) && n > 0);
    const maxSerial = serials.length > 0 ? Math.max(...serials) : boothVoters.length;
    if (maxSerial <= 0) {
      pushToast({ title: "No numbered voters in this booth", variant: "error" });
      return;
    }

    const batchSize = Math.max(5, Math.min(200, Number(sliceBatchSize) || 30));
    const inputs = [];
    let pageIdx = 1;
    for (let start = 1; start <= maxSerial; start += batchSize) {
      const end = Math.min(maxSerial, start + batchSize - 1);
      const worker = targetWorkers[(pageIdx - 1) % targetWorkers.length]!;
      inputs.push({
        boothNumber: selectedBooth,
        pannaName: `Panna ${pageIdx} (S.No ${start}-${end})`,
        serialFrom: start,
        serialTo: end,
        assignedWorkerId: worker.id,
        assignedWorkerName: worker.name,
        assignedWorkerEmail: worker.email,
      });
      pageIdx += 1;
    }

    setSlicing(true);
    try {
      await pannaRepository.createMany(session.tenantId, inputs);
      await auditRepository.record({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "panna.auto_sliced",
        entityType: "panna",
        entityId: selectedBooth,
        summary: `Auto-sliced Booth ${selectedBooth} into ${inputs.length} Panna batches across ${targetWorkers.length} worker(s)`,
      });
      pushToast({
        title: `Created ${inputs.length} Panna batches`,
        variant: "success",
      });
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Auto-slice failed",
        description: error instanceof Error ? error.message : "Error",
        variant: "error",
      });
    } finally {
      setSlicing(false);
    }
  }

  async function handleToggleHouseVisited(houseKey: string) {
    if (!activePanna) return;
    const currentlyVisited = activePanna.visitedHouseKeys.includes(houseKey);
    const updated = await pannaRepository.toggleHouseVisited(
      session.tenantId,
      activePanna.id,
      houseKey,
      !currentlyVisited,
      session.role === "field_worker" ? session.email : undefined
    );
    setAssignments((prev) =>
      prev.map((a) => (a.id === updated.id ? updated : a))
    );
  }

  async function handleBulkFamilyOutreach(
    group: HouseholdGroup,
    outreachStatus: VoterOutreachStatus
  ) {
    await Promise.all(
      group.members.map((m) =>
        voterRepository.update(session.tenantId, m.id, { outreachStatus })
      )
    );
    if (activePanna && !activePanna.visitedHouseKeys.includes(group.houseKey)) {
      await handleToggleHouseVisited(group.houseKey);
    }
    pushToast({
      title: `Updated ${group.members.length} family member(s)`,
      description: `Marked ${outreachStatus.replace(/_/g, " ")}`,
      variant: "success",
    });
    await loadAll();
  }

  async function handleDownloadOfflinePack() {
    if (selectedBooth === "all") {
      pushToast({ title: "Choose a booth to cache offline", variant: "error" });
      return;
    }
    const [boothVoters, allContacts] = await Promise.all([
      voterRepository.listAllByTenant(session.tenantId),
      contactRepository.listByTenant(session.tenantId).catch(() => []),
    ]);
    const filteredVoters = boothVoters.filter(
      (v) => v.boothNumber === selectedBooth
    );
    const filteredContacts = allContacts.filter(
      (c) => !c.boothNumber || c.boothNumber === selectedBooth
    );
    saveOfflineBoothPack({
      tenantId: session.tenantId,
      boothNumber: selectedBooth,
      savedAt: new Date().toISOString(),
      voters: filteredVoters,
      contacts: filteredContacts,
    });
    pushToast({
      title: `Booth ${selectedBooth} cached offline`,
      description: `${filteredVoters.length} voters & ${filteredContacts.length} contacts ready without signal.`,
      variant: "success",
    });
  }

  async function handleDeletePanna(assignmentId: string) {
    await pannaRepository.delete(session.tenantId, assignmentId);
    if (selectedPannaId === assignmentId) setSelectedPannaId("all");
    pushToast({ title: "Panna batch removed" });
    await loadAll();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-slate-900">
            Panna Slicer &amp; Door-to-Door Family Cards
          </h1>
          <p className="text-sm text-slate-600">
            Work through assigned serial ranges (30 voters/Panna) and mark entire joint families in one doorstep tap.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {offlineFallbackUsed && (
            <Badge tone="amber">
              <WifiOff className="h-3 w-3" />
              Offline Cache Active
            </Badge>
          )}
          {canOffline && selectedBooth !== "all" && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleDownloadOfflinePack()}
            >
              <Download className="h-4 w-4" />
              Save Booth {selectedBooth} Offline
            </Button>
          )}
        </div>
      </div>

      {/* Filters & Active Panna Bar */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase text-slate-500">
              Booth Filter
            </label>
            <select
              value={selectedBooth}
              onChange={(e) => {
                setSelectedBooth(e.target.value);
                setSelectedPannaId("all");
              }}
              className="mt-1 control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Booths ({voters.length})</option>
              {boothOptions.map((b) => (
                <option key={b} value={b}>
                  Booth {b}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 min-w-[220px]">
            <label className="block text-[11px] font-semibold uppercase text-slate-500">
              Assigned Panna Batch ({assignments.length})
            </label>
            <select
              value={selectedPannaId}
              onChange={(e) => setSelectedPannaId(e.target.value)}
              className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="all">All Households in Selected Booth</option>
              {assignments.map((p) => (
                <option key={p.id} value={p.id}>
                  Booth {p.boothNumber} · {p.pannaName} → {p.assignedWorkerName} (
                  {p.visitedHouseKeys.length} houses visited)
                </option>
              ))}
            </select>
          </div>
        </div>

        {activePanna && (
          <div className="rounded-none border border-indigo-200 bg-indigo-50/60 p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs">
              <p className="font-bold text-indigo-950">
                Active: Booth {activePanna.boothNumber} · {activePanna.pannaName}
              </p>
              <p className="text-indigo-800">
                Worker: {activePanna.assignedWorkerName} ·{" "}
                {activePanna.visitedHouseKeys.length} / {houses.length} houses visited
              </p>
            </div>
            <div className="w-full sm:w-48">
              <ShimmerProgress
                value={
                  houses.length > 0
                    ? Math.round(
                        (activePanna.visitedHouseKeys.length / houses.length) *
                          100
                      )
                    : 0
                }
              />
            </div>
          </div>
        )}
      </Card>

      {/* Manager Auto-Slicer Tool */}
      {isManager && (
        <Card className="p-5 space-y-3 border-slate-200">
          <div className="flex items-center gap-2">
            <Scissors className="h-4 w-4 text-[#5865F2]" />
            <h2 className="text-sm font-bold text-slate-900">
              Auto-Slice Booth into Panna Batches (Panna Pramukh Assigner)
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="text-xs font-semibold text-slate-600">
                Voters per Panna Batch
              </label>
              <input
                type="number"
                min={5}
                max={200}
                value={sliceBatchSize}
                onChange={(e) => setSliceBatchSize(e.target.value)}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="text-xs font-semibold text-slate-600">
                Distribute Across Workers ({selectedWorkerEmails.length} selected)
              </label>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {workers.map((w) => {
                  const active = selectedWorkerEmails.includes(w.email);
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() =>
                        setSelectedWorkerEmails((prev) =>
                          prev.includes(w.email)
                            ? prev.filter((e) => e !== w.email)
                            : [...prev, w.email]
                        )
                      }
                      className={`rounded-full px-3 py-1 text-xs font-medium border transition ${
                        active
                          ? "bg-[#5865F2] text-white border-[#5865F2]"
                          : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {w.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-xs text-slate-500">
              Pick a specific Booth above, tick workers, and generate S.No batches in one tap.
            </p>
            <Button
              size="sm"
              disabled={slicing || selectedBooth === "all"}
              onClick={() => void handleAutoSliceBooth()}
            >
              <Plus className="h-4 w-4" />
              {slicing ? "Slicing..." : `Auto-Slice Booth ${selectedBooth === "all" ? "" : selectedBooth}`}
            </Button>
          </div>

          {assignments.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
              {assignments.slice(0, 12).map((a) => (
                <div
                  key={a.id}
                  className="inline-flex items-center gap-1.5 rounded-none border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBooth(a.boothNumber);
                      setSelectedPannaId(a.id);
                    }}
                    className="font-medium text-slate-800 hover:text-[#5865F2]"
                  >
                    B{a.boothNumber}: {a.pannaName} ({a.assignedWorkerName})
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeletePanna(a.id)}
                    className="text-slate-400 hover:text-red-600"
                    aria-label="Delete Panna batch"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Doorstep Family Cards List */}
      {loading ? (
        <Skeleton className="h-72 rounded-none" />
      ) : houses.length === 0 ? (
        <EmptyState
          icon={<BookOpenCheck className="h-6 w-6" />}
          title="No Households Match Filter"
          description="Add or import voters first, or choose a different booth / Panna batch."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {houses.map((group) => {
            const isHouseVisited =
              activePanna?.visitedHouseKeys.includes(group.houseKey) ??
              group.members.every(
                (m) =>
                  m.outreachStatus &&
                  m.outreachStatus !== "pending"
              );
            const primaryPhone = group.members.find((m) => m.mobileNumber)
              ?.mobileNumber;
            return (
              <Card
                key={group.houseKey}
                className={`p-5 space-y-3 transition ${
                  isHouseVisited
                    ? "border-emerald-300 bg-emerald-50/30"
                    : "border-slate-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-none bg-indigo-50 text-indigo-600">
                      <Home className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="font-bold text-slate-900">
                        House #{group.houseNumber} · Booth {group.boothNumber}
                      </p>
                      <p className="text-xs text-slate-500">
                        {group.village} · {formatTabularNumber(group.members.length)} elector(s)
                        {group.minSerial > 0
                          ? ` · S.No ${group.minSerial}${group.maxSerial !== group.minSerial ? `–${group.maxSerial}` : ""}`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <Badge tone={isHouseVisited ? "success" : "neutral"}>
                    {isHouseVisited ? "Visited" : "Pending Visit"}
                  </Badge>
                </div>

                <div className="divide-y divide-slate-100 rounded-none border border-slate-100 bg-white">
                  {group.members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {m.serialNumber ? `#${m.serialNumber} ` : ""}
                          {m.voterName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {m.relativeName} · {m.age ?? "—"} / {m.gender}{" "}
                          {m.epicId ? `· ${m.epicId}` : ""}
                        </p>
                      </div>
                      <Badge
                        tone={
                          m.outreachStatus === "slip_delivered"
                            ? "success"
                            : m.outreachStatus === "outstation_migrant" ||
                                m.outreachStatus === "shifted"
                              ? "amber"
                              : m.outreachStatus === "deceased_unavailable"
                                ? "danger"
                                : m.outreachStatus === "contacted"
                                  ? "brand"
                                  : "neutral"
                        }
                      >
                        {(m.outreachStatus ?? "pending").replace(/_/g, " ")}
                      </Badge>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {activePanna && (
                    <Button
                      size="sm"
                      variant={isHouseVisited ? "outline" : "primary"}
                      onClick={() => void handleToggleHouseVisited(group.houseKey)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {isHouseVisited ? "Visited" : "Mark House Visited"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      void handleBulkFamilyOutreach(group, "slip_delivered")
                    }
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    All Slips Delivered
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void handleBulkFamilyOutreach(group, "outstation_migrant")
                    }
                  >
                    <Plane className="h-3.5 w-3.5" />
                    Family Outstation
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const msg = buildFamilySlipsMessage(
                        group.members,
                        session.tenantName ?? "Booth Desk"
                      );
                      openWhatsAppShare(msg, primaryPhone);
                    }}
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                    WhatsApp Family Slip
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function PannaDoorstepView() {
  return (
    <TenantGate requiredPermission="panna_doorstep">
      {(session) => <PannaDoorstepInner session={session} />}
    </TenantGate>
  );
}
