"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  createColumnHelper,
  createSortedRowModel,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowUpDown,
  Camera,
  Check,
  CheckCircle2,
  Database,
  Edit3,
  FileSpreadsheet,
  Home,
  LayoutGrid,
  ListPlus,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  Search,
  Table2,
  Ticket,
  Trash2,
  Zap,
} from "lucide-react";
import type {
  BoothRecord,
  SessionPayload,
  VoterListRecord,
  VoterOutreachStatus,
  VoterRecord,
} from "@/domain/types";
import {
  canDeleteVoters,
  canEditVoters,
  canManageBoothsAndLists,
  hasWorkerPermission,
} from "@/lib/auth/rbac";
import { VoiceSearchButton } from "@/components/ui/VoiceSearchButton";
import {
  buildFamilySlipsMessage,
  buildVoterSlipMessage,
  exportRowsToExcel,
  exportTableToPdf,
  openWhatsAppShare,
} from "@/lib/export-share";
import { boothRepository } from "@/repositories";
import { voterRepository } from "@/repositories";
import { auditRepository } from "@/repositories";
import { formatTabularNumber } from "@/lib/utils";
import { useToast } from "@/components/providers/AppProviders";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
} from "@/components/ui/primitives";
import { TenantGate } from "@/components/layout/TenantGate";
import { VoterFormDrawer } from "@/features/voters/VoterFormDrawer";
import { VoterSlipModal } from "@/features/voters/VoterSlipModal";
import { HouseholdDrawer } from "@/features/voters/HouseholdDrawer";
import { HouseWalklistView } from "@/features/voters/HouseWalklistView";
import { VoterListScannerModal } from "@/features/voters/VoterListScannerModal";

const OUTREACH_BADGE_MAP: Record<
  VoterOutreachStatus,
  { tone: "neutral" | "brand" | "success" | "amber" | "danger"; labelKey: VoterOutreachStatus }
> = {
  pending: { tone: "neutral", labelKey: "pending" },
  contacted: { tone: "brand", labelKey: "contacted" },
  slip_delivered: { tone: "success", labelKey: "slip_delivered" },
  assistance_needed: { tone: "amber", labelKey: "assistance_needed" },
  shifted: { tone: "danger", labelKey: "shifted" },
  outstation_migrant: { tone: "amber", labelKey: "outstation_migrant" },
  deceased_unavailable: { tone: "danger", labelKey: "deceased_unavailable" },
};

const voterTableFeatures = tableFeatures({
  rowSelectionFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns,
});

const columnHelper = createColumnHelper<typeof voterTableFeatures, VoterRecord>();

function VoterDatabaseInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const t = useTranslations("voters");
  const tOutreach = useTranslations("outreach");
  const searchParams = useSearchParams();
  const { pushToast } = useToast();
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [lists, setLists] = useState<VoterListRecord[]>([]);
  const [booths, setBooths] = useState<BoothRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchText, setSearchText] = useState(
    () => searchParams.get("q") ?? ""
  );
  const [boothFilter, setBoothFilter] = useState(
    () => searchParams.get("booth") ?? ""
  );
  const [villageFilter, setVillageFilter] = useState("");
  const [genderFilter, setGenderFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [outreachFilter, setOutreachFilter] = useState("");
  const [deskQuery, setDeskQuery] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "cards" | "walklist">("table");
  const [targetListId, setTargetListId] = useState("");

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [editingVoter, setEditingVoter] = useState<VoterRecord | null>(null);
  const [slipVoter, setSlipVoter] = useState<VoterRecord | null>(null);
  const [householdVoter, setHouseholdVoter] = useState<VoterRecord | null>(null);

  const allowEdit =
    canEditVoters(session.role) &&
    hasWorkerPermission(session, "edit_voters");
  const allowDelete = canDeleteVoters(session.role);
  const allowLists = canManageBoothsAndLists(session.role);

  const loadData = useCallback(async () => {
    const [res, voterLists, boothList] = await Promise.all([
      voterRepository.queryVoters({
        tenantId: session.tenantId,
        page: 1,
        pageSize: 5000,
        search: searchText,
        boothNumber: boothFilter,
        village: villageFilter,
        gender: genderFilter,
        status: statusFilter,
        outreachStatus: outreachFilter,
        sortBy: "updatedAt",
        sortDir: "desc",
      }),
      boothRepository.listVoterLists(session.tenantId),
      boothRepository.listByTenant(session.tenantId),
    ]);
    setVoters(res.items);
    setLists(voterLists);
    setBooths(boothList);
    setTargetListId((prev) =>
      prev && voterLists.some((l) => l.id === prev)
        ? prev
        : (voterLists[0]?.id ?? "")
    );
    setLoading(false);
  }, [
    session.tenantId,
    searchText,
    boothFilter,
    villageFilter,
    genderFilter,
    statusFilter,
    outreachFilter,
  ]);

  const displayedVoters = useMemo(() => {
    const q = deskQuery.trim();
    if (!q) return voters;
    const upperQ = q.toUpperCase();
    const lowerQ = q.toLowerCase();
    return voters.filter((v) => {
      if (v.serialNumber && v.serialNumber === q) return true;
      if (v.epicId && v.epicId.toUpperCase().endsWith(upperQ)) return true;
      return v.normalizedVoterName.includes(lowerQ);
    });
  }, [voters, deskQuery]);

  const handleQuickVerify = useCallback(
    async (v: VoterRecord) => {
      if (!allowEdit) return;
      await voterRepository.update(session.tenantId, v.id, {
        status: v.status === "verified" ? "active" : "verified",
      });
      pushToast({
        title:
          v.status === "verified"
            ? `Unverified ${v.voterName}`
            : `Verified ${v.voterName}`,
        variant: "success",
      });
      await loadData();
    },
    [allowEdit, loadData, pushToast, session.tenantId]
  );

  const handleUpdateOutreach = useCallback(
    async (v: VoterRecord, outreachStatus: VoterOutreachStatus) => {
      if (!allowEdit) return;
      await voterRepository.update(session.tenantId, v.id, {
        outreachStatus,
      });
      pushToast({
        title: `${v.voterName}: ${tOutreach(outreachStatus)}`,
        variant: "success",
      });
      await loadData();
    },
    [allowEdit, loadData, pushToast, session.tenantId, tOutreach]
  );

  const orgName = session.tenantName ?? "CivicLedger Workspace";

  const handleWhatsAppSlip = useCallback(
    (v: VoterRecord) => {
      const booth = booths.find((b) => b.boothNumber === v.boothNumber) ?? null;
      const msg = buildVoterSlipMessage(v, orgName, booth);
      openWhatsAppShare(msg, v.mobileNumber);
      if (allowEdit && v.outreachStatus !== "slip_delivered") {
        handleUpdateOutreach(v, "slip_delivered").catch(() => undefined);
      }
    },
    [allowEdit, booths, handleUpdateOutreach, orgName]
  );

  const handleWhatsAppFamily = useCallback(
    (members: VoterRecord[]) => {
      if (members.length === 0) return;
      const first = members[0]!;
      const booth =
        booths.find((b) => b.boothNumber === first.boothNumber) ?? null;
      const phone = members.find((m) => m.mobileNumber)?.mobileNumber;
      openWhatsAppShare(buildFamilySlipsMessage(members, orgName, booth), phone);
    },
    [booths, orgName]
  );

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (active) {
        loadData().catch(() => {
          if (active) setLoading(false);
        });
      }
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadData]);

  const columns = useMemo(
    () =>
      columnHelper.columns([
        columnHelper.display({
          id: "select",
          header: ({ table }) => (
            <input
              type="checkbox"
              aria-label="Select all rows"
              checked={table.getIsAllRowsSelected()}
              onChange={table.getToggleAllRowsSelectedHandler()}
              className="h-4 w-4 rounded border-slate-300 text-[#5865F2]"
            />
          ),
          cell: ({ row }) => (
            <input
              type="checkbox"
              aria-label={`Select ${row.original.voterName}`}
              checked={row.getIsSelected()}
              onChange={row.getToggleSelectedHandler()}
              className="h-4 w-4 rounded border-slate-300 text-[#5865F2]"
            />
          ),
        }),
        columnHelper.accessor("serialNumber", {
          header: "S.No",
          cell: (info) => (
            <span className="tabular-nums-mono text-xs text-slate-600">
              {info.getValue() || "—"}
            </span>
          ),
        }),
        columnHelper.accessor("voterName", {
          header: "Voter Name",
          cell: (info) => {
            const row = info.row.original;
            return (
              <div className="min-w-0">
                <p className="font-semibold text-slate-900 truncate">
                  {row.voterName}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {row.relationType}: {row.relativeName}
                </p>
              </div>
            );
          },
        }),
        columnHelper.accessor("epicId", {
          header: "EPIC ID",
          cell: (info) => (
            <span className="tabular-nums-mono text-xs font-medium text-slate-700">
              {info.getValue() || "—"}
            </span>
          ),
        }),
        columnHelper.accessor("boothNumber", {
          header: "Booth",
          cell: (info) => (
            <Badge tone="brand">Booth {info.getValue()}</Badge>
          ),
        }),
        columnHelper.accessor("village", {
          header: "Village / Locality",
          cell: (info) => (
            <span className="text-xs text-slate-700 truncate block max-w-[140px]">
              {info.getValue()}
            </span>
          ),
        }),
        columnHelper.accessor("age", {
          header: "Age / Gender",
          cell: (info) => {
            const row = info.row.original;
            return (
              <span className="tabular-nums-mono text-xs text-slate-700">
                {row.age ?? "—"} · {row.gender}
              </span>
            );
          },
        }),
        columnHelper.accessor("status", {
          header: "Status",
          cell: (info) => {
            const status = info.getValue();
            const tone =
              status === "verified"
                ? "success"
                : status === "flagged_duplicate"
                  ? "amber"
                  : status === "archived"
                    ? "neutral"
                    : "brand";
            return <Badge tone={tone}>{status.replace("_", " ")}</Badge>;
          },
        }),
        columnHelper.display({
          id: "outreach",
          header: "Outreach",
          cell: ({ row }) => {
            const o = row.original.outreachStatus ?? "pending";
            const meta = OUTREACH_BADGE_MAP[o];
            return <Badge tone={meta.tone}>{tOutreach(meta.labelKey)}</Badge>;
          },
        }),
        columnHelper.accessor("completenessScore", {
          header: "Completeness",
          cell: (info) => (
            <span className="tabular-nums-mono text-xs font-semibold text-slate-700">
              {info.getValue()}%
            </span>
          ),
        }),
        columnHelper.display({
          id: "actions",
          header: "Actions",
          cell: ({ row }) => {
            const v = row.original;
            return (
              <div className="inline-flex items-center gap-1.5">
                {v.mobileNumber && (
                  <a
                    href={`tel:${v.mobileNumber.replace(/[^\d+]/g, "")}`}
                    title={t("call")}
                    className="inline-flex items-center rounded-none border border-sky-200 bg-sky-50 px-2 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100"
                  >
                    <Phone className="h-3.5 w-3.5" />
                  </a>
                )}
                {allowEdit && v.status !== "verified" && (
                  <button
                    type="button"
                    title="Mark verified"
                    onClick={() => handleQuickVerify(v)}
                    className="inline-flex items-center gap-1 rounded-none border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  title="Household / Family"
                  onClick={() => setHouseholdVoter(v)}
                  className="inline-flex items-center rounded-none border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <Home className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="Print Booth Slip"
                  onClick={() => setSlipVoter(v)}
                  className="inline-flex items-center rounded-none border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <Ticket className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title={t("shareWhatsapp")}
                  onClick={() => handleWhatsAppSlip(v)}
                  className="inline-flex items-center rounded-none border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                </button>
                {allowEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingVoter(v);
                      setDrawerOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-none border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                )}
              </div>
            );
          },
        }),
      ]),
    [allowEdit, handleQuickVerify, handleWhatsAppSlip, t, tOutreach]
  );

  const table = useTable(
    {
      features: voterTableFeatures,
      columns,
      data: displayedVoters,
      getRowId: (row) => row.id,
      enableRowSelection: true,
    },
    (state) => ({
      sorting: state.sorting,
      rowSelection: state.rowSelection,
    })
  );

  const rows = table.getRowModel().rows;
  const selectedIds = useMemo(
    () =>
      Object.entries(table.state.rowSelection ?? {})
        .filter(([, selected]) => selected)
        .map(([id]) => id),
    [table.state.rowSelection]
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => 60,
    overscan: 8,
  });

  async function handleBulkVerify() {
    if (selectedIds.length === 0) return;
    await Promise.all(
      selectedIds.map((id) =>
        voterRepository.update(session.tenantId, id, { status: "verified" })
      )
    );
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "voter.bulk_verified",
      entityType: "voter",
      entityId: selectedIds[0],
      summary: `Verified ${selectedIds.length} voter records`,
    });
    table.resetRowSelection();
    pushToast({
      title: `Verified ${selectedIds.length} Voters`,
      variant: "success",
    });
    await loadData();
  }

  async function handleBulkDelete() {
    if (!allowDelete || selectedIds.length === 0) return;
    const count = await voterRepository.deleteMany(
      session.tenantId,
      selectedIds
    );
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "voter.bulk_deleted",
      entityType: "voter",
      entityId: selectedIds[0],
      summary: `Deleted ${count} voter records`,
    });
    table.resetRowSelection();
    pushToast({ title: `Deleted ${count} Voters`, variant: "success" });
    await loadData();
  }

  async function handleAddToList() {
    if (!targetListId || selectedIds.length === 0) return;
    const target = lists.find((l) => l.id === targetListId);
    if (!target) return;
    const merged = Array.from(new Set([...target.voterIds, ...selectedIds]));
    await boothRepository.updateVoterListMembers(
      session.tenantId,
      target.id,
      merged
    );
    table.resetRowSelection();
    pushToast({
      title: "Added to Voter List",
      description: `${selectedIds.length} voters linked to "${target.name}".`,
      variant: "success",
    });
    await loadData();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t("title")}
          </h1>
          <p className="text-sm text-slate-600">
            {formatTabularNumber(displayedVoters.length)} matching records
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="inline-flex flex-wrap rounded-full border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === "table"
                  ? "bg-[#5865F2] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Table2 className="h-3.5 w-3.5 shrink-0" />
              <span>{t("viewTable")}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === "cards"
                  ? "bg-[#5865F2] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
              <span>{t("viewCards")}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("walklist")}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === "walklist"
                  ? "bg-[#5865F2] text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Home className="h-3.5 w-3.5 shrink-0" />
              <span>{t("viewWalklist")}</span>
            </button>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              exportTableToPdf({
                title: t("title"),
                subtitle: `Filtered Voter List (${displayedVoters.length} records)`,
                organizationName: orgName,
                headers: [
                  "S.No",
                  "Voter Name",
                  "Relative",
                  "EPIC ID",
                  "Booth",
                  "Village",
                  "House #",
                  "Phone",
                  "Outreach",
                ],
                rows: displayedVoters.map((v) => [
                  v.serialNumber || "—",
                  v.voterName,
                  `${v.relationType}: ${v.relativeName}`,
                  v.epicId || "—",
                  v.boothNumber,
                  v.village,
                  v.houseNumber || "—",
                  v.mobileNumber || "—",
                  tOutreach(v.outreachStatus ?? "pending"),
                ]),
              })
            }
            disabled={displayedVoters.length === 0}
          >
            <Printer className="h-3.5 w-3.5" />
            PDF
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              exportRowsToExcel({
                sheetName: "Voters List",
                fileName: `civicledger-voters-${new Date().toISOString().slice(0, 10)}.xlsx`,
                rows: displayedVoters.map((v) => ({
                  Serial: v.serialNumber,
                  VoterName: v.voterName,
                  RelativeName: v.relativeName,
                  Relation: v.relationType,
                  Age: v.age ?? "",
                  Gender: v.gender,
                  EPIC: v.epicId ?? "",
                  Booth: v.boothNumber,
                  Part: v.partNumber,
                  Village: v.village,
                  HouseNo: v.houseNumber,
                  Mobile: v.mobileNumber ?? "",
                  Status: v.status,
                  Outreach: v.outreachStatus ?? "pending",
                  Notes: v.fieldNotes ?? "",
                })),
              })
            }
            disabled={displayedVoters.length === 0}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel
          </Button>
          {allowEdit && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setScannerOpen(true)}
                className="border-indigo-200 bg-indigo-50 text-[#5865F2] hover:bg-indigo-100"
              >
                <Camera className="h-4 w-4" />
                Scan List
              </Button>
              <Button
                onClick={() => {
                  setEditingVoter(null);
                  setDrawerOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                {t("addVoter")}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Filters Card */}
      <Card className="p-4 sm:p-5 space-y-3">
        {/* Quick Booth Desk Lookup */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center rounded-none border border-[#5865F2]/20 bg-[#5865F2]/5 px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5865F2] shrink-0">
            <Zap className="h-3.5 w-3.5" />
            <span>{t("quickDeskLabel")}</span>
          </div>
          <input
            type="search"
            value={deskQuery}
            onChange={(e) => setDeskQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && displayedVoters.length > 0) {
                e.preventDefault();
                setSlipVoter(displayedVoters[0]);
              }
            }}
            placeholder={t("quickDeskPlaceholder")}
            aria-label={t("quickDeskLabel")}
            className="flex-1 control-radius border border-slate-200 bg-white px-3 py-1.5 text-sm focus:border-[#5865F2] focus:outline-none"
          />
          {deskQuery.trim() && displayedVoters.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSlipVoter(displayedVoters[0])}
              className="shrink-0 bg-white"
            >
              <Ticket className="h-3.5 w-3.5" />
              {t("slip")} ({displayedVoters[0].voterName})
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="w-full control-radius border border-slate-200 bg-white pl-9 pr-10 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
            <div className="absolute right-1.5 top-1">
              <VoiceSearchButton onTranscript={(spoken) => setSearchText(spoken)} />
            </div>
          </div>
          <input
            type="text"
            value={boothFilter}
            onChange={(e) => setBoothFilter(e.target.value)}
            placeholder="Booth #"
            className="w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
          />
          <input
            type="text"
            value={villageFilter}
            onChange={(e) => setVillageFilter(e.target.value)}
            placeholder="Village / Locality"
            className="w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
          />
          <div className="flex gap-2">
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value)}
              aria-label="Filter by gender"
              className="w-full control-radius border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-[#5865F2] focus:outline-none"
            >
              <option value="">All Genders</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
              <option value="unspecified">Unspecified</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="w-full control-radius border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-[#5865F2] focus:outline-none"
            >
              <option value="">All Status</option>
              <option value="active">Active</option>
              <option value="verified">Verified</option>
              <option value="flagged_duplicate">Duplicate</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          <select
            value={outreachFilter}
            onChange={(e) => setOutreachFilter(e.target.value)}
            aria-label={tOutreach("label")}
            className="w-full control-radius border border-slate-200 bg-white px-2.5 py-2 text-xs focus:border-[#5865F2] focus:outline-none"
          >
            <option value="">{tOutreach("all")}</option>
            <option value="pending">{tOutreach("pending")}</option>
            <option value="contacted">{tOutreach("contacted")}</option>
            <option value="slip_delivered">{tOutreach("slip_delivered")}</option>
            <option value="assistance_needed">{tOutreach("assistance_needed")}</option>
            <option value="shifted">{tOutreach("shifted")}</option>
            <option value="outstation_migrant">{tOutreach("outstation_migrant")}</option>
            <option value="deceased_unavailable">{tOutreach("deceased_unavailable")}</option>
          </select>
        </div>

        {(searchText ||
          boothFilter ||
          villageFilter ||
          genderFilter ||
          statusFilter ||
          outreachFilter ||
          deskQuery) && (
          <div className="mt-3 flex justify-end">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setSearchText("");
                setBoothFilter("");
                setVillageFilter("");
                setGenderFilter("");
                setStatusFilter("");
                setOutreachFilter("");
                setDeskQuery("");
              }}
            >
              {t("resetFilters")}
            </Button>
          </div>
        )}

        {selectedIds.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-none border border-[#5865F2]/20 bg-[#5865F2]/5 px-4 py-2.5">
            <span className="text-xs font-semibold text-[#5865F2]">
              {selectedIds.length} voter(s) selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {allowEdit && (
                <Button size="sm" variant="success" onClick={handleBulkVerify}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Mark Verified
                </Button>
              )}
              {allowLists && lists.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={targetListId}
                    onChange={(e) => setTargetListId(e.target.value)}
                    aria-label="Select voter list"
                    className="h-9 control-radius border border-slate-200 bg-white px-2.5 text-xs"
                  >
                    {lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="outline" onClick={handleAddToList}>
                    <ListPlus className="h-3.5 w-3.5" />
                    Add to List
                  </Button>
                </div>
              )}
              {allowDelete && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleBulkDelete}
                  className="text-red-600 border-red-200 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Results Views */}
      {loading ? (
        <Skeleton className="h-96 rounded-none" />
      ) : displayedVoters.length === 0 ? (
        <EmptyState
          icon={<Database className="h-6 w-6" />}
          title={t("noVotersTitle")}
          description="Add voter records manually, import a CSV/XLSX roll, or clear active filters."
          action={
            allowEdit ? (
              <Button
                onClick={() => {
                  setEditingVoter(null);
                  setDrawerOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Add First Voter
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === "walklist" ? (
        <HouseWalklistView
          voters={displayedVoters}
          allowEdit={allowEdit}
          onVerify={handleQuickVerify}
          onUpdateOutreach={handleUpdateOutreach}
          onOpenSlip={setSlipVoter}
          onWhatsAppVoter={handleWhatsAppSlip}
          onWhatsAppFamily={handleWhatsAppFamily}
          onEdit={(v) => {
            setEditingVoter(v);
            setDrawerOpen(true);
          }}
        />
      ) : (
        <>
          {/* Mobile Voter Cards (always on <md when table mode, or anytime when cards mode) */}
          <div
            className={
              viewMode === "cards"
                ? "grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3"
                : "grid grid-cols-1 gap-3 md:hidden"
            }
          >
            {displayedVoters.map((v) => {
              const outreach = v.outreachStatus ?? "pending";
              const meta = OUTREACH_BADGE_MAP[outreach];
              return (
                <Card key={v.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {v.serialNumber && (
                          <span className="tabular-nums-mono rounded-none bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">
                            #{v.serialNumber}
                          </span>
                        )}
                        <span className="tabular-nums-mono text-[11px] font-semibold text-[#5865F2]">
                          {v.epicId || "No EPIC"}
                        </span>
                      </div>
                      <h3 className="mt-1 truncate text-base font-bold text-slate-900">
                        {v.voterName}
                      </h3>
                      <p className="truncate text-xs text-slate-600">
                        {v.relativeName
                          ? `${v.relationType ?? "Rel"}: ${v.relativeName}`
                          : "—"}
                        {v.age ? ` · ${v.age} yrs` : ""} · {v.gender}
                      </p>
                    </div>
                    <Badge tone={v.status === "verified" ? "success" : "brand"}>
                      {v.status === "verified" ? t("verified") : t("pending")}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-none bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <span>
                      Booth <strong>{v.boothNumber || "—"}</strong>
                    </span>
                    <span>
                      House <strong>{v.houseNumber || "—"}</strong>
                    </span>
                    <span className="truncate">{v.village}</span>
                  </div>

                  {v.fieldNotes && (
                    <p className="rounded-none bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-xs text-amber-900">
                      Note: {v.fieldNotes}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={meta.tone}>{tOutreach(meta.labelKey)}</Badge>
                    {allowEdit && (
                      <select
                        value={outreach}
                        aria-label={`${tOutreach("label")} - ${v.voterName}`}
                        onChange={(e) =>
                          handleUpdateOutreach(
                            v,
                            e.target.value as VoterOutreachStatus
                          )
                        }
                        className="control-radius border border-slate-200 bg-white px-2 py-1 text-xs focus:border-[#5865F2] focus:outline-none"
                      >
                        <option value="pending">{tOutreach("pending")}</option>
                        <option value="contacted">{tOutreach("contacted")}</option>
                        <option value="slip_delivered">{tOutreach("slip_delivered")}</option>
                        <option value="assistance_needed">{tOutreach("assistance_needed")}</option>
                        <option value="shifted">{tOutreach("shifted")}</option>
                        <option value="outstation_migrant">{tOutreach("outstation_migrant")}</option>
                        <option value="deceased_unavailable">{tOutreach("deceased_unavailable")}</option>
                      </select>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                    {v.mobileNumber ? (
                      <a
                        href={`tel:${v.mobileNumber.replace(/[^\d+]/g, "")}`}
                        className="inline-flex flex-1 min-w-[80px] min-h-9 items-center justify-center gap-1 rounded-none border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                      >
                        <Phone className="h-3.5 w-3.5 shrink-0" />
                        {t("call")}
                      </a>
                    ) : (
                      <span className="inline-flex flex-1 min-w-[80px] min-h-9 items-center justify-center rounded-none border border-slate-100 bg-slate-50 px-2 py-1.5 text-[11px] text-slate-400">
                        No phone
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleWhatsAppSlip(v)}
                      className="inline-flex flex-1 min-w-[92px] min-h-9 items-center justify-center gap-1 rounded-none border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                    >
                      <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                      {t("shareWhatsapp")}
                    </button>
                    {allowEdit && (
                      <button
                        type="button"
                        onClick={() => handleQuickVerify(v)}
                        className={`inline-flex flex-1 min-w-[82px] min-h-9 items-center justify-center gap-1 rounded-none border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                          v.status === "verified"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        {v.status === "verified" ? t("verified") : t("verify")}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSlipVoter(v)}
                      className="inline-flex flex-1 min-w-[76px] min-h-9 items-center justify-center gap-1 rounded-none border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-[#5865F2] hover:bg-indigo-100 cursor-pointer"
                    >
                      <Ticket className="h-3.5 w-3.5 shrink-0" />
                      {t("slip")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHouseholdVoter(v)}
                      className="inline-flex flex-1 min-w-[80px] min-h-9 items-center justify-center gap-1 rounded-none border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Home className="h-3.5 w-3.5 shrink-0" />
                      {t("family")}
                    </button>
                    {allowEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingVoter(v);
                          setDrawerOpen(true);
                        }}
                        className="col-span-2 sm:col-span-5 inline-flex h-8 items-center justify-center gap-1 rounded-none border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        {t("edit")}
                      </button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>

          <Card
            className={
              viewMode === "table"
                ? "hidden md:block overflow-hidden p-0"
                : "hidden"
            }
          >
          <div
            ref={scrollContainerRef}
            className="max-h-[560px] overflow-auto"
          >
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      return (
                        <th key={header.id} className="px-4 py-3 whitespace-nowrap">
                          {header.isPlaceholder ? null : canSort ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                            >
                              <table.FlexRender header={header} />
                              <ArrowUpDown className="h-3 w-3" />
                            </button>
                          ) : (
                            <table.FlexRender header={header} />
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {(() => {
                  const virtualItems = rowVirtualizer.getVirtualItems();
                  const paddingTop =
                    virtualItems.length > 0 ? virtualItems[0].start : 0;
                  const paddingBottom =
                    virtualItems.length > 0
                      ? rowVirtualizer.getTotalSize() -
                        virtualItems[virtualItems.length - 1].end
                      : 0;
                  return (
                    <>
                      {paddingTop > 0 && (
                        <tr aria-hidden="true">
                          <td
                            colSpan={table.getAllLeafColumns().length}
                            style={{ height: `${paddingTop}px`, padding: 0 }}
                          />
                        </tr>
                      )}
                      {virtualItems.map((virtualRow) => {
                        const row = rows[virtualRow.index];
                        return (
                          <tr
                            key={row.id}
                            data-index={virtualRow.index}
                            style={{ height: `${virtualRow.size}px` }}
                            className="border-b border-slate-100 hover:bg-slate-50/80 transition-colors"
                          >
                            {row.getAllCells().map((cell) => (
                              <td
                                key={cell.id}
                                className="px-4 py-2.5 align-middle whitespace-nowrap"
                              >
                                <table.FlexRender cell={cell} />
                              </td>
                            ))}
                          </tr>
                        );
                      })}
                      {paddingBottom > 0 && (
                        <tr aria-hidden="true">
                          <td
                            colSpan={table.getAllLeafColumns().length}
                            style={{ height: `${paddingBottom}px`, padding: 0 }}
                          />
                        </tr>
                      )}
                    </>
                  );
                })()}
              </tbody>
            </table>
          </div>
        </Card>
        </>
      )}

      <VoterFormDrawer
        open={drawerOpen}
        tenantId={session.tenantId}
        session={session}
        editingVoter={editingVoter}
        onClose={() => setDrawerOpen(false)}
        onSaved={() => {
          loadData().catch(() => undefined);
        }}
      />

      <VoterListScannerModal
        open={scannerOpen}
        session={session}
        initialBooth={boothFilter}
        onClose={() => setScannerOpen(false)}
        onImported={() => {
          loadData().catch(() => undefined);
        }}
      />

      <VoterSlipModal
        voter={slipVoter}
        booth={
          slipVoter
            ? booths.find((b) => b.boothNumber === slipVoter.boothNumber) ?? null
            : null
        }
        organizationName={orgName}
        onMarkSlipDelivered={async (v) => {
          await handleUpdateOutreach(v, "slip_delivered");
        }}
        onClose={() => setSlipVoter(null)}
      />

      <HouseholdDrawer
        anchorVoter={householdVoter}
        tenantId={session.tenantId}
        organizationName={orgName}
        onClose={() => setHouseholdVoter(null)}
        onSelectVoter={(v) => {
          setHouseholdVoter(null);
          if (allowEdit) {
            setEditingVoter(v);
            setDrawerOpen(true);
          } else {
            setSlipVoter(v);
          }
        }}
      />
    </div>
  );
}

export default function VoterDatabase() {
  return (
    <TenantGate requiredPermission="view_voters">
      {(session) => <VoterDatabaseInner session={session} />}
    </TenantGate>
  );
}
