"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Building2,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  MapPin,
  MessageCircle,
  Navigation,
  Plus,
  Printer,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type {
  BoothRecord,
  SessionPayload,
  VoterRecord,
  WorkerRecord,
} from "@/domain/types";
import { canManageBoothsAndLists } from "@/lib/auth/rbac";
import {
  buildBoothShareMessage,
  exportRowsToExcel,
  exportTableToPdf,
  openWhatsAppShare,
} from "@/lib/export-share";
import { auditRepository } from "@/repositories";
import { boothRepository } from "@/repositories";
import { voterRepository } from "@/repositories";
import { workerRepository } from "@/repositories";
import { buildSafeMapsHref, formatTabularNumber } from "@/lib/utils";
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

function BoothManagementInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const t = useTranslations("booths");
  const { pushToast } = useToast();
  const canManage = canManageBoothsAndLists(session.role);

  const [booths, setBooths] = useState<BoothRecord[]>([]);
  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BoothRecord | null>(null);
  const [boothNumber, setBoothNumber] = useState("");
  const [boothName, setBoothName] = useState("");
  const [pollingStationName, setPollingStationName] = useState("");
  const [pollingStationAddress, setPollingStationAddress] = useState("");
  const [mapsUrl, setMapsUrl] = useState("");
  const [village, setVillage] = useState("");
  const [partNumber, setPartNumber] = useState("");
  const [assignedWorkerIds, setAssignedWorkerIds] = useState<string[]>([]);
  const [blaName, setBlaName] = useState("");
  const [blaPhone, setBlaPhone] = useState("");
  const [hasRamp, setHasRamp] = useState(false);
  const [hasDrinkingWater, setHasDrinkingWater] = useState(false);
  const [hasShade, setHasShade] = useState(false);
  const [hasElectricity, setHasElectricity] = useState(false);
  const [kitReady, setKitReady] = useState(false);

  const loadAll = useCallback(async () => {
    const [b, v, w] = await Promise.all([
      boothRepository.listByTenant(session.tenantId),
      voterRepository.listAllByTenant(session.tenantId),
      workerRepository.listByTenant(session.tenantId),
    ]);
    setBooths(b);
    setVoters(v);
    setWorkers(w);
    setLoading(false);
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      boothRepository.listByTenant(session.tenantId),
      voterRepository.listAllByTenant(session.tenantId),
      workerRepository.listByTenant(session.tenantId),
    ])
      .then(([b, v, w]) => {
        if (!active) return;
        setBooths(b);
        setVoters(v);
        setWorkers(w);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId]);

  const voterCountsByBooth = useMemo(() => {
    const map = new Map<
      string,
      { total: number; verified: number; reached: number }
    >();
    for (const v of voters) {
      const prev = map.get(v.boothNumber) ?? {
        total: 0,
        verified: 0,
        reached: 0,
      };
      prev.total += 1;
      if (v.status === "verified") prev.verified += 1;
      if (v.outreachStatus && v.outreachStatus !== "pending") prev.reached += 1;
      map.set(v.boothNumber, prev);
    }
    return map;
  }, [voters]);

  const workerMap = useMemo(() => {
    const map = new Map<string, WorkerRecord>();
    for (const w of workers) map.set(w.id, w);
    return map;
  }, [workers]);

  function openCreate() {
    setEditing(null);
    setBoothNumber("");
    setBoothName("");
    setPollingStationName("");
    setPollingStationAddress("");
    setMapsUrl("");
    setVillage("");
    setPartNumber("");
    setAssignedWorkerIds([]);
    setBlaName("");
    setBlaPhone("");
    setHasRamp(false);
    setHasDrinkingWater(false);
    setHasShade(false);
    setHasElectricity(false);
    setKitReady(false);
    setModalOpen(true);
  }

  function openEdit(booth: BoothRecord) {
    setEditing(booth);
    setBoothNumber(booth.boothNumber);
    setBoothName(booth.boothName);
    setPollingStationName(booth.pollingStationName);
    setPollingStationAddress(booth.pollingStationAddress);
    setMapsUrl(booth.mapsUrl ?? "");
    setVillage(booth.village);
    setPartNumber(booth.partNumber);
    setAssignedWorkerIds(booth.assignedWorkerIds);
    setBlaName(booth.blaName ?? "");
    setBlaPhone(booth.blaPhone ?? "");
    setHasRamp(Boolean(booth.hasRamp));
    setHasDrinkingWater(Boolean(booth.hasDrinkingWater));
    setHasShade(Boolean(booth.hasShade));
    setHasElectricity(Boolean(booth.hasElectricity));
    setKitReady(Boolean(booth.kitReady));
    setModalOpen(true);
  }

  function toggleWorker(id: string) {
    setAssignedWorkerIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload = {
        boothNumber,
        boothName,
        pollingStationName,
        pollingStationAddress,
        mapsUrl: mapsUrl.trim(),
        village,
        partNumber,
        assignedWorkerIds,
        blaName: blaName.trim(),
        blaPhone: blaPhone.trim(),
        hasRamp,
        hasDrinkingWater,
        hasShade,
        hasElectricity,
        kitReady,
      };
      if (editing) {
        const updated = await boothRepository.update(
          session.tenantId,
          editing.id,
          payload
        );
        await auditRepository.record({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "booth.updated",
          entityType: "booth",
          entityId: updated.id,
          summary: `Updated Booth ${updated.boothNumber} (${updated.boothName})`,
        });
        pushToast({ title: "Booth Updated", variant: "success" });
      } else {
        const created = await boothRepository.create(
          session.tenantId,
          payload
        );
        await auditRepository.record({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "booth.created",
          entityType: "booth",
          entityId: created.id,
          summary: `Created Booth ${created.boothNumber} (${created.boothName})`,
        });
        pushToast({ title: "Booth Created", variant: "success" });
      }
      setModalOpen(false);
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Booth Save Error",
        description:
          error instanceof Error ? error.message : "Could not save booth.",
        variant: "error",
      });
    }
  }

  async function handleDelete(booth: BoothRecord) {
    await boothRepository.delete(session.tenantId, booth.id);
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "booth.deleted",
      entityType: "booth",
      entityId: booth.id,
      summary: `Deleted Booth ${booth.boothNumber}`,
    });
    pushToast({ title: `Deleted Booth ${booth.boothNumber}` });
    await loadAll();
  }

  async function handleAutoDiscoverBooths() {
    const existingSet = new Set(booths.map((b) => b.boothNumber));
    const missingMap = new Map<string, VoterRecord>();
    for (const v of voters) {
      const bn = v.boothNumber.trim();
      if (bn && !existingSet.has(bn) && !missingMap.has(bn)) {
        missingMap.set(bn, v);
      }
    }
    if (missingMap.size === 0) {
      pushToast({ title: "All voter booth numbers are already configured." });
      return;
    }
    let createdCount = 0;
    for (const [bn, sample] of missingMap.entries()) {
      await boothRepository.create(session.tenantId, {
        boothNumber: bn,
        boothName: `Booth ${bn}`,
        pollingStationName: sample.pollingStation || `Polling Station ${bn}`,
        pollingStationAddress: sample.address || "",
        village: sample.village || "Unspecified",
        partNumber: sample.partNumber || "",
        assignedWorkerIds: [],
      });
      createdCount += 1;
    }
    pushToast({
      title: `Discovered ${createdCount} Booth(s)`,
      variant: "success",
    });
    await loadAll();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Booth Management
          </h1>
          <p className="text-sm text-slate-600">
            Manage polling booths, station addresses, worker assignments, and
            real-time voter coverage.
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={handleAutoDiscoverBooths}>
              Auto-Discover from Voters
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Booth
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-52 rounded-none" />
          ))}
        </div>
      ) : booths.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="No Booths Configured"
          description="Create polling booths to organize voter rolls and assign field workers."
          action={
            canManage ? (
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Add First Booth
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {booths.map((booth, idx) => {
            const counts = voterCountsByBooth.get(booth.boothNumber) ?? {
              total: 0,
              verified: 0,
              reached: 0,
            };
            const safeMapsUrl = buildSafeMapsHref(
              booth.mapsUrl,
              `${booth.pollingStationName} ${booth.village}`
            );
            return (
              <Card key={booth.id} staggerIndex={idx} className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Badge tone="brand">Booth {booth.boothNumber}</Badge>
                    <h2 className="mt-2 text-base font-bold text-slate-900">
                      {booth.boothName}
                    </h2>
                    <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <MapPin className="h-3.5 w-3.5" />
                      {booth.pollingStationName} · {booth.village}
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(booth)}
                        aria-label={`Edit Booth ${booth.boothNumber}`}
                        className="rounded-none p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(booth)}
                        aria-label={`Delete Booth ${booth.boothNumber}`}
                        className="rounded-none p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-none bg-slate-50 border border-slate-200 p-2.5">
                    <span className="text-slate-500">Voters</span>
                    <p className="tabular-nums-mono text-base font-bold text-slate-900">
                      {formatTabularNumber(counts.total)}
                    </p>
                  </div>
                  <div className="rounded-none bg-emerald-50 border border-emerald-200 p-2.5">
                    <span className="text-emerald-700">Verified</span>
                    <p className="tabular-nums-mono text-base font-bold text-emerald-800">
                      {formatTabularNumber(counts.verified)}
                    </p>
                  </div>
                  <div className="rounded-none bg-indigo-50 border border-indigo-200 p-2.5">
                    <span className="text-indigo-700">Reached</span>
                    <p className="tabular-nums-mono text-base font-bold text-indigo-800">
                      {formatTabularNumber(counts.reached)}
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <ShimmerProgress
                    value={
                      counts.total > 0
                        ? Math.round((counts.verified / counts.total) * 100)
                        : 0
                    }
                    label="Verification Progress"
                  />
                  <ShimmerProgress
                    value={
                      counts.total > 0
                        ? Math.round((counts.reached / counts.total) * 100)
                        : 0
                    }
                    label="Outreach Progress"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 pb-1">
                    <Badge tone={booth.kitReady ? "success" : "amber"}>
                      {booth.kitReady ? "Poll Kit Ready" : "Kit Pending"}
                    </Badge>
                    {booth.blaName && (
                      <Badge tone="brand">
                        BLA: {booth.blaName}
                        {booth.blaPhone ? ` (${booth.blaPhone})` : ""}
                      </Badge>
                    )}
                    {booth.hasRamp && <Badge tone="neutral">Ramp</Badge>}
                    {booth.hasDrinkingWater && <Badge tone="neutral">Water</Badge>}
                    {booth.hasShade && <Badge tone="neutral">Shade</Badge>}
                    {booth.hasElectricity && <Badge tone="neutral">Power</Badge>}
                  </div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    Assigned Workers ({booth.assignedWorkerIds.length})
                  </p>
                  {booth.assignedWorkerIds.length === 0 ? (
                    <p className="text-xs text-slate-400">No workers assigned</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {booth.assignedWorkerIds.map((wid) => (
                        <Badge key={wid} tone="neutral">
                          {workerMap.get(wid)?.name ?? "Worker"}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-100 pt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Part {booth.partNumber || "—"}
                  </span>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        openWhatsAppShare(
                          buildBoothShareMessage(
                            booth,
                            session.tenantName ?? "CivicLedger Workspace",
                            counts
                          )
                        )
                      }
                      title={t("shareWhatsapp")}
                      className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const boothVoters = voters.filter(
                          (v) => v.boothNumber === booth.boothNumber
                        );
                        exportRowsToExcel({
                          sheetName: `Booth ${booth.boothNumber}`,
                          fileName: `booth-${booth.boothNumber}-voters.xlsx`,
                          rows: boothVoters.map((v) => ({
                            Serial: v.serialNumber,
                            Name: v.voterName,
                            Relative: v.relativeName,
                            EPIC: v.epicId ?? "",
                            HouseNo: v.houseNumber,
                            Village: v.village,
                            Mobile: v.mobileNumber ?? "",
                            Outreach: v.outreachStatus ?? "pending",
                          })),
                        });
                      }}
                      disabled={counts.total === 0}
                      className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-[#5865F2] disabled:opacity-40 cursor-pointer"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Excel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const boothVoters = voters.filter(
                          (v) => v.boothNumber === booth.boothNumber
                        );
                        exportTableToPdf({
                          title: `Booth ${booth.boothNumber} — ${booth.boothName}`,
                          subtitle: `${booth.pollingStationName} · ${booth.village}`,
                          organizationName:
                            session.tenantName ?? "CivicLedger Workspace",
                          headers: [
                            "S.No",
                            "Voter Name",
                            "Relative",
                            "EPIC ID",
                            "House #",
                            "Mobile",
                          ],
                          rows: boothVoters.map((v) => [
                            v.serialNumber || "—",
                            v.voterName,
                            v.relativeName,
                            v.epicId || "—",
                            v.houseNumber || "—",
                            v.mobileNumber || "—",
                          ]),
                        });
                      }}
                      disabled={counts.total === 0}
                      className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-[#5865F2] disabled:opacity-40 cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      PDF
                    </button>
                    {safeMapsUrl && (
                      <a
                        href={safeMapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                      >
                        <Navigation className="h-3.5 w-3.5" />
                        {t("openMaps")}
                      </a>
                    )}
                    <Link
                      href={`/app/voters?booth=${encodeURIComponent(booth.boothNumber)}`}
                      className="inline-flex items-center gap-1 font-semibold text-[#5865F2] hover:underline"
                    >
                      View Voters
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
            onClick={() => setModalOpen(false)}
          />
          <Card className="relative z-10 w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? "Edit Booth" : "Create Polling Booth"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-none p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Booth Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={boothNumber}
                    onChange={(e) => setBoothNumber(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Part Number
                  </label>
                  <input
                    type="text"
                    value={partNumber}
                    onChange={(e) => setPartNumber(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Booth Name *
                </label>
                <input
                  type="text"
                  required
                  value={boothName}
                  onChange={(e) => setBoothName(e.target.value)}
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Polling Station Name *
                </label>
                <input
                  type="text"
                  required
                  value={pollingStationName}
                  onChange={(e) => setPollingStationName(e.target.value)}
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Village / Locality *
                  </label>
                  <input
                    type="text"
                    required
                    value={village}
                    onChange={(e) => setVillage(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Station Address
                  </label>
                  <input
                    type="text"
                    value={pollingStationAddress}
                    onChange={(e) => setPollingStationAddress(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  {t("mapsUrlLabel")}
                </label>
                <input
                  type="text"
                  value={mapsUrl}
                  onChange={(e) => setMapsUrl(e.target.value)}
                  placeholder="https://maps.google.com/?q=28.6139,77.2090 or 28.6139,77.2090"
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              {/* BLA & Pre-Poll Readiness Checklist */}
              <div className="rounded-none border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                <p className="text-xs font-bold text-slate-800">
                  BLA Contact &amp; Pre-Poll Readiness Kit
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={blaName}
                    onChange={(e) => setBlaName(e.target.value)}
                    placeholder="Booth Level Agent (BLA) Name"
                    className="w-full control-radius border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={blaPhone}
                    onChange={(e) => setBlaPhone(e.target.value)}
                    placeholder="BLA Mobile Number"
                    className="w-full control-radius border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-slate-700 pt-1">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={kitReady}
                      onChange={(e) => setKitReady(e.target.checked)}
                    />
                    Poll Kit Ready
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasRamp}
                      onChange={(e) => setHasRamp(e.target.checked)}
                    />
                    PwD Ramp
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasDrinkingWater}
                      onChange={(e) => setHasDrinkingWater(e.target.checked)}
                    />
                    Drinking Water
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasShade}
                      onChange={(e) => setHasShade(e.target.checked)}
                    />
                    Shade / Tent
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasElectricity}
                      onChange={(e) => setHasElectricity(e.target.checked)}
                    />
                    Electricity / Fan
                  </label>
                </div>
              </div>

              {workers.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Assign Field Workers
                  </label>
                  <div className="max-h-32 overflow-y-auto rounded-none border border-slate-200 p-2 space-y-1">
                    {workers.map((w) => (
                      <label
                        key={w.id}
                        className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer px-1 py-0.5"
                      >
                        <input
                          type="checkbox"
                          checked={assignedWorkerIds.includes(w.id)}
                          onChange={() => toggleWorker(w.id)}
                        />
                        <span>
                          {w.name} ({w.role.replace("_", " ")})
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit">Save Booth</Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function BoothManagement() {
  return (
    <TenantGate>
      {(session) => <BoothManagementInner session={session} />}
    </TenantGate>
  );
}
