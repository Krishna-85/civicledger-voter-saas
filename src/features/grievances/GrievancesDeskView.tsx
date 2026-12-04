"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Megaphone,
  MessageCircle,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type {
  GrievanceCategory,
  GrievancePriority,
  GrievanceRecord,
  GrievanceStatus,
  SessionPayload,
} from "@/domain/types";
import { canManageWorkers } from "@/lib/auth/rbac";
import { openWhatsAppShare } from "@/lib/export-share";
import { formatTabularNumber } from "@/lib/utils";
import { auditRepository, grievanceRepository } from "@/repositories";
import { useToast } from "@/components/providers/AppProviders";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
} from "@/components/ui/primitives";
import { TenantGate } from "@/components/layout/TenantGate";

const CATEGORY_LABELS: Record<GrievanceCategory, string> = {
  water: "Water Supply / Handpump",
  electricity: "Electricity / Streetlight",
  road_drain: "Road / Drain / Nali",
  pension_ration: "Pension / Ration / Docs",
  health_sanitation: "Health / Safai",
  other: "Other Civic Issue",
};

function GrievancesDeskInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const { pushToast } = useToast();
  const isManager = canManageWorkers(session.role);

  const [grievances, setGrievances] = useState<GrievanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [modalOpen, setModalOpen] = useState(false);

  const [citizenName, setCitizenName] = useState("");
  const [citizenPhone, setCitizenPhone] = useState("");
  const [boothNumber, setBoothNumber] = useState("");
  const [village, setVillage] = useState("");
  const [address, setAddress] = useState("");
  const [category, setCategory] = useState<GrievanceCategory>("water");
  const [priority, setPriority] = useState<GrievancePriority>("medium");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    try {
      const list = await grievanceRepository.listByTenant(session.tenantId);
      setGrievances(list);
    } catch {
      setGrievances([]);
    } finally {
      setLoading(false);
    }
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    grievanceRepository
      .listByTenant(session.tenantId)
      .then((list) => {
        if (!active) return;
        setGrievances(list);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setGrievances([]);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId]);

  const stats = useMemo(
    () => ({
      total: grievances.length,
      open: grievances.filter(
        (g) => g.status === "logged" || g.status === "in_review"
      ).length,
      escalated: grievances.filter((g) => g.status === "escalated").length,
      resolved: grievances.filter((g) => g.status === "resolved").length,
    }),
    [grievances]
  );

  const visibleGrievances = useMemo(() => {
    if (statusFilter === "all") return grievances;
    return grievances.filter((g) => g.status === statusFilter);
  }, [grievances, statusFilter]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      const created = await grievanceRepository.create(
        session.tenantId,
        {
          citizenName,
          citizenPhone,
          boothNumber,
          village,
          address,
          category,
          title,
          description,
          priority,
        },
        { userId: session.userId, displayName: session.displayName }
      );
      await auditRepository.record({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "grievance.logged",
        entityType: "grievance",
        entityId: created.id,
        summary: `Logged Jan Samasya "${created.title}" in Booth ${created.boothNumber}`,
      });
      pushToast({ title: "Civic Issue Logged", variant: "success" });
      setModalOpen(false);
      setCitizenName("");
      setCitizenPhone("");
      setTitle("");
      setDescription("");
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Failed to log issue",
        description: error instanceof Error ? error.message : "Validation error",
        variant: "error",
      });
    }
  }

  async function handleStatusChange(
    g: GrievanceRecord,
    nextStatus: GrievanceStatus
  ) {
    const updated = await grievanceRepository.updateStatus(
      session.tenantId,
      g.id,
      {
        status: nextStatus,
        resolutionNotes: notesDraft[g.id] ?? g.resolutionNotes ?? "",
      }
    );
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "grievance.status_updated",
      entityType: "grievance",
      entityId: g.id,
      summary: `Updated "${g.title}" to ${nextStatus}`,
    });
    pushToast({
      title: `Marked ${updated.status.replace("_", " ")}`,
      variant: "success",
    });
    await loadAll();
  }

  function handleWhatsAppUpdate(g: GrievanceRecord) {
    const statusText = g.status.replace("_", " ").toUpperCase();
    const msg = [
      `Namaste ${g.citizenName},`,
      `Your Ward/Booth ${g.boothNumber} civic request update:`,
      `Issue: ${g.title} (${CATEGORY_LABELS[g.category]})`,
      `Current Status: *${statusText}*`,
      g.resolutionNotes ? `Update Note: ${g.resolutionNotes}` : "",
      `— ${session.tenantName ?? "Booth Help Desk"}`,
    ]
      .filter(Boolean)
      .join("\n");
    openWhatsAppShare(msg, g.citizenPhone);
  }

  async function handleDelete(g: GrievanceRecord) {
    await grievanceRepository.delete(session.tenantId, g.id);
    pushToast({ title: "Ticket removed" });
    await loadAll();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold tracking-tight text-slate-900">
            Jan Samasya &amp; Citizen Grievance Desk
          </h1>
          <p className="text-sm text-slate-600">
            Log local civic issues (water, street lights, roads, ration/pension) during booth visits and send WhatsApp resolution updates.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Log Mohalla Issue
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Total Issues</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
            {formatTabularNumber(stats.total)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Open / Review</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-600">
            {formatTabularNumber(stats.open)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Escalated</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600">
            {formatTabularNumber(stats.escalated)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase text-slate-500">Resolved</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600">
            {formatTabularNumber(stats.resolved)}
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        {["all", "logged", "in_review", "escalated", "resolved"].map((st) => (
          <Button
            key={st}
            size="sm"
            variant={statusFilter === st ? "primary" : "outline"}
            onClick={() => setStatusFilter(st)}
          >
            {st === "all" ? "All Tickets" : st.replace("_", " ")}
          </Button>
        ))}
      </div>

      {loading ? (
        <Skeleton className="h-72 rounded-none" />
      ) : visibleGrievances.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="h-6 w-6" />}
          title="No Grievances Logged"
          description="Record ward water, electricity, road, or pension issues directly from citizens."
          action={
            <Button onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              Log First Issue
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {visibleGrievances.map((g) => (
            <Card key={g.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-bold text-slate-900">{g.title}</h2>
                  <p className="text-xs text-slate-500">
                    {g.citizenName}{" "}
                    {g.citizenPhone ? `(${g.citizenPhone})` : ""} · Booth{" "}
                    {g.boothNumber} {g.village ? `· ${g.village}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge
                    tone={
                      g.priority === "urgent"
                        ? "danger"
                        : g.priority === "high"
                          ? "amber"
                          : "neutral"
                    }
                  >
                    {g.priority}
                  </Badge>
                  <Badge
                    tone={
                      g.status === "resolved"
                        ? "success"
                        : g.status === "escalated"
                          ? "danger"
                          : g.status === "in_review"
                            ? "brand"
                            : "neutral"
                    }
                  >
                    {g.status.replace("_", " ")}
                  </Badge>
                </div>
              </div>

              <Badge tone="neutral">{CATEGORY_LABELS[g.category]}</Badge>
              <p className="text-xs text-slate-700">{g.description}</p>
              <p className="text-[11px] text-slate-400">
                Logged by {g.reportedByName} ·{" "}
                {new Date(g.createdAt).toLocaleDateString()}
              </p>

              <input
                type="text"
                value={notesDraft[g.id] ?? g.resolutionNotes ?? ""}
                onChange={(e) =>
                  setNotesDraft((prev) => ({ ...prev, [g.id]: e.target.value }))
                }
                placeholder="Resolution / action note..."
                className="w-full control-radius border border-slate-200 px-3 py-1.5 text-xs"
              />

              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {g.status === "logged" && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleStatusChange(g, "in_review")}
                  >
                    In Review
                  </Button>
                )}
                {g.status !== "escalated" && g.status !== "resolved" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleStatusChange(g, "escalated")}
                  >
                    Escalate
                  </Button>
                )}
                {g.status !== "resolved" && (
                  <Button
                    size="sm"
                    onClick={() => void handleStatusChange(g, "resolved")}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mark Resolved
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleWhatsAppUpdate(g)}
                >
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                  WhatsApp Update
                </Button>
                {isManager && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void handleDelete(g)}
                    className="text-red-600 border-red-200 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </Card>
          ))}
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
                Log Citizen Grievance / Ward Issue
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-none p-1 text-slate-400 hover:bg-slate-100"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Citizen Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={citizenName}
                    onChange={(e) => setCitizenName(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Mobile Number
                  </label>
                  <input
                    type="text"
                    value={citizenPhone}
                    onChange={(e) => setCitizenPhone(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Booth Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={boothNumber}
                    onChange={(e) => setBoothNumber(e.target.value)}
                    placeholder="101"
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Village / Mohalla
                  </label>
                  <input
                    type="text"
                    value={village}
                    onChange={(e) => setVillage(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Issue Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as GrievanceCategory)
                    }
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Priority
                  </label>
                  <select
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as GrievancePriority)
                    }
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Issue Headline *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Broken handpump near Primary School"
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Details &amp; Location Landmark *
                </label>
                <textarea
                  required
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Street / Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit">Log Issue</Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function GrievancesDeskView() {
  return (
    <TenantGate requiredPermission="grievances">
      {(session) => <GrievancesDeskInner session={session} />}
    </TenantGate>
  );
}
