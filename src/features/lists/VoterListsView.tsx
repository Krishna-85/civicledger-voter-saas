"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Camera,
  Download,
  FileSpreadsheet,
  ListChecks,
  MessageCircle,
  Plus,
  Printer,
  Search,
  Trash2,
  UserMinus,
  UserPlus,
} from "lucide-react";
import type {
  SessionPayload,
  VoterListRecord,
  VoterRecord,
} from "@/domain/types";
import { canManageBoothsAndLists } from "@/lib/auth/rbac";
import {
  buildVoterListShareMessage,
  exportRowsToExcel,
  exportTableToPdf,
  openWhatsAppShare,
} from "@/lib/export-share";
import { escapeCsvCell } from "@/lib/security/sanitize";
import { boothRepository } from "@/repositories";
import { voterRepository } from "@/repositories";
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
import { VoterListScannerModal } from "@/features/voters/VoterListScannerModal";

function VoterListsInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const tScanner = useTranslations("scanner");
  const { pushToast } = useToast();
  const canManage = canManageBoothsAndLists(session.role);

  const [lists, setLists] = useState<VoterListRecord[]>([]);
  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [activeListId, setActiveListId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [scannerOpen, setScannerOpen] = useState(false);

  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [pickerQuery, setPickerQuery] = useState("");

  const loadAll = useCallback(async () => {
    const [l, v] = await Promise.all([
      boothRepository.listVoterLists(session.tenantId),
      voterRepository.listAllByTenant(session.tenantId),
    ]);
    setLists(l);
    setVoters(v);
    setActiveListId((prev) =>
      prev && l.some((x) => x.id === prev) ? prev : (l[0]?.id ?? null)
    );
    setLoading(false);
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      boothRepository.listVoterLists(session.tenantId),
      voterRepository.listAllByTenant(session.tenantId),
    ])
      .then(([l, v]) => {
        if (!active) return;
        setLists(l);
        setVoters(v);
        setActiveListId((prev) =>
          prev && l.some((x) => x.id === prev) ? prev : (l[0]?.id ?? null)
        );
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId]);

  const voterMap = useMemo(() => {
    const map = new Map<string, VoterRecord>();
    for (const v of voters) map.set(v.id, v);
    return map;
  }, [voters]);

  const activeList = useMemo(
    () => lists.find((l) => l.id === activeListId) ?? null,
    [lists, activeListId]
  );

  const memberVoters = useMemo(() => {
    if (!activeList) return [];
    return activeList.voterIds
      .map((id) => voterMap.get(id))
      .filter((v): v is VoterRecord => Boolean(v));
  }, [activeList, voterMap]);

  const candidateVoters = useMemo(() => {
    if (!activeList) return [];
    const memberSet = new Set(activeList.voterIds);
    const q = pickerQuery.trim().toLowerCase();
    return voters
      .filter((v) => !memberSet.has(v.id))
      .filter((v) => {
        if (!q) return true;
        return (
          v.normalizedVoterName.includes(q) ||
          (v.epicId?.toLowerCase().includes(q) ?? false) ||
          v.boothNumber.toLowerCase().includes(q) ||
          v.village.toLowerCase().includes(q)
        );
      })
      .slice(0, 12);
  }, [activeList, voters, pickerQuery]);

  async function handleCreateList(e: React.FormEvent) {
    e.preventDefault();
    try {
      const created = await boothRepository.createVoterList(
        session.tenantId,
        { name: newName, description: newDesc }
      );
      setNewName("");
      setNewDesc("");
      setActiveListId(created.id);
      pushToast({ title: "Voter List Created", variant: "success" });
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Create Failed",
        description:
          error instanceof Error ? error.message : "Could not create list.",
        variant: "error",
      });
    }
  }

  async function handleAddMember(voterId: string) {
    if (!activeList) return;
    await boothRepository.updateVoterListMembers(
      session.tenantId,
      activeList.id,
      [...activeList.voterIds, voterId]
    );
    await loadAll();
  }

  async function handleRemoveMember(voterId: string) {
    if (!activeList) return;
    await boothRepository.updateVoterListMembers(
      session.tenantId,
      activeList.id,
      activeList.voterIds.filter((id) => id !== voterId)
    );
    await loadAll();
  }

  async function handleDeleteList(listId: string) {
    await boothRepository.deleteVoterList(session.tenantId, listId);
    pushToast({ title: "Voter List Deleted" });
    await loadAll();
  }

  async function handleRenameActiveList() {
    if (!activeList) return;
    const nextName = window.prompt("Rename voter list:", activeList.name);
    if (!nextName || nextName.trim().length < 2) return;
    await boothRepository.renameVoterList(
      session.tenantId,
      activeList.id,
      nextName.trim(),
      activeList.description
    );
    pushToast({ title: "List Renamed", variant: "success" });
    await loadAll();
  }

  async function handleBulkLinkBooth(boothNo: string) {
    if (!activeList || !boothNo.trim()) return;
    const matchingIds = voters
      .filter((v) => v.boothNumber === boothNo.trim())
      .map((v) => v.id);
    if (matchingIds.length === 0) {
      pushToast({ title: `No voters found in Booth ${boothNo}`, variant: "error" });
      return;
    }
    await boothRepository.updateVoterListMembers(
      session.tenantId,
      activeList.id,
      [...activeList.voterIds, ...matchingIds]
    );
    pushToast({
      title: `Linked Booth ${boothNo}`,
      description: `Added ${matchingIds.length} voter references.`,
      variant: "success",
    });
    await loadAll();
  }

  function exportListCsv() {
    if (!activeList) return;
    const headers = [
      "Serial",
      "Voter Name",
      "Relative Name",
      "EPIC ID",
      "Booth",
      "Village",
      "House No",
      "Age",
      "Gender",
    ];
    const rows = [
      headers.map(escapeCsvCell).join(","),
      ...memberVoters.map((v) =>
        [
          v.serialNumber,
          v.voterName,
          v.relativeName,
          v.epicId ?? "",
          v.boothNumber,
          v.village,
          v.houseNumber,
          v.age ?? "",
          v.gender,
        ]
          .map(escapeCsvCell)
          .join(",")
      ),
    ];
    const blob = new Blob([rows.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeList.name.replace(/\s+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportListExcel() {
    if (!activeList) return;
    exportRowsToExcel({
      sheetName: activeList.name,
      fileName: `${activeList.name.replace(/\s+/g, "-").toLowerCase()}.xlsx`,
      rows: memberVoters.map((v) => ({
        Serial: v.serialNumber,
        VoterName: v.voterName,
        RelativeName: v.relativeName,
        EPIC: v.epicId ?? "",
        Booth: v.boothNumber,
        Village: v.village,
        HouseNo: v.houseNumber,
        Age: v.age ?? "",
        Gender: v.gender,
        Mobile: v.mobileNumber ?? "",
      })),
    });
  }

  function exportListPdf() {
    if (!activeList) return;
    exportTableToPdf({
      title: activeList.name,
      subtitle: activeList.description || "Voter Outreach List",
      organizationName: session.tenantName ?? "CivicLedger Workspace",
      headers: [
        "S.No",
        "Voter Name",
        "Relative Name",
        "EPIC ID",
        "Booth",
        "Village",
        "House #",
        "Phone",
      ],
      rows: memberVoters.map((v) => [
        v.serialNumber || "—",
        v.voterName,
        v.relativeName,
        v.epicId || "—",
        v.boothNumber,
        v.village,
        v.houseNumber || "—",
        v.mobileNumber || "—",
      ]),
    });
  }

  function shareListWhatsapp() {
    if (!activeList) return;
    openWhatsAppShare(
      buildVoterListShareMessage(
        activeList.name,
        memberVoters,
        session.tenantName ?? "CivicLedger Workspace"
      )
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Reference-Based Voter Lists
          </h1>
          <p className="text-sm text-slate-600">
            Organize outreach &amp; polling-day checklists via voter ID
            references — zero voter record duplication.
          </p>
        </div>
        {activeList && (
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setScannerOpen(true)}
                className="border-indigo-200 bg-indigo-50 text-[#5865F2] hover:bg-indigo-100"
              >
                <Camera className="h-4 w-4" />
                {tScanner("buttonLabel")}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={exportListPdf}
              disabled={memberVoters.length === 0}
            >
              <Printer className="h-4 w-4" />
              Export PDF
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={exportListExcel}
              disabled={memberVoters.length === 0}
            >
              <FileSpreadsheet className="h-4 w-4" />
              Export Excel
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={exportListCsv}
              disabled={memberVoters.length === 0}
            >
              <Download className="h-4 w-4" />
              CSV
            </Button>
            <Button
              size="sm"
              variant="success"
              onClick={shareListWhatsapp}
              disabled={memberVoters.length === 0}
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp List
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-80 rounded-none" />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Sidebar Lists */}
          <Card className="no-print p-5 lg:col-span-4 space-y-4">
            {canManage && (
              <form onSubmit={handleCreateList} className="space-y-2">
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="New list name (e.g. Booth 101 Follow-up)"
                  className="w-full control-radius border border-slate-200 px-3 py-2 text-xs focus:border-[#5865F2] focus:outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    placeholder="Optional description"
                    className="flex-1 control-radius border border-slate-200 px-3 py-2 text-xs focus:border-[#5865F2] focus:outline-none"
                  />
                  <Button type="submit" size="sm">
                    <Plus className="h-3.5 w-3.5" />
                    Create
                  </Button>
                </div>
              </form>
            )}

            {lists.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No voter lists created yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {lists.map((l) => (
                  <li
                    key={l.id}
                    className={`flex items-center justify-between rounded-none border px-3 py-2.5 text-xs transition-colors ${
                      activeList?.id === l.id
                        ? "border-[#5865F2] bg-[#5865F2]/8 text-[#5865F2]"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveListId(l.id)}
                      className="flex-1 text-left cursor-pointer"
                    >
                      <p className="font-semibold">{l.name}</p>
                      <p className="text-[11px] opacity-75">
                        {formatTabularNumber(l.voterIds.length)} referenced
                        voters
                      </p>
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => handleDeleteList(l.id)}
                        aria-label={`Delete ${l.name}`}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Active List Content */}
          <div className="lg:col-span-8 space-y-6">
            {!activeList ? (
              <EmptyState
                icon={<ListChecks className="h-6 w-6" />}
                title="Select or Create a Voter List"
                description="Voter lists store lightweight references to existing voter records."
              />
            ) : (
              <>
                <Card className="p-6">
                  <div className="flex items-start justify-between border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">
                        {activeList.name}
                      </h2>
                      {activeList.description && (
                        <p className="text-xs text-slate-500">
                          {activeList.description}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {canManage && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="no-print"
                          onClick={handleRenameActiveList}
                        >
                          Rename
                        </Button>
                      )}
                      <Badge tone="brand">
                        {formatTabularNumber(memberVoters.length)} members
                      </Badge>
                    </div>
                  </div>

                  {memberVoters.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      No voters linked yet. Add voters below or via bulk
                      selection in Voter Database.
                    </p>
                  ) : (
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">Voter</th>
                            <th className="py-2 pr-3">EPIC</th>
                            <th className="py-2 pr-3">Booth / Serial</th>
                            <th className="py-2 pr-3">Village</th>
                            {canManage && (
                              <th className="no-print py-2 text-right">
                                Remove
                              </th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {memberVoters.map((v) => (
                            <tr key={v.id}>
                              <td className="py-2.5 pr-3">
                                <p className="font-semibold text-slate-900">
                                  {v.voterName}
                                </p>
                                <p className="text-slate-500">
                                  {v.relativeName}
                                </p>
                              </td>
                              <td className="py-2.5 pr-3 tabular-nums-mono">
                                {v.epicId || "—"}
                              </td>
                              <td className="py-2.5 pr-3">
                                Booth {v.boothNumber} · #{v.serialNumber || "—"}
                              </td>
                              <td className="py-2.5 pr-3">{v.village}</td>
                              {canManage && (
                                <td className="no-print py-2.5 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveMember(v.id)}
                                    className="inline-flex items-center gap-1 rounded-none px-2 py-1 text-red-600 hover:bg-red-50 cursor-pointer"
                                  >
                                    <UserMinus className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                {canManage && (
                  <Card className="no-print p-6 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        Link Voters to &ldquo;{activeList.name}&rdquo;
                      </h3>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          id="bulk-booth-input"
                          placeholder="Booth #"
                          className="w-24 control-radius border border-slate-200 px-2.5 py-1.5 text-xs"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const el = document.getElementById(
                              "bulk-booth-input"
                            ) as HTMLInputElement | null;
                            if (el?.value) {
                              handleBulkLinkBooth(el.value);
                              el.value = "";
                            }
                          }}
                        >
                          Link Entire Booth
                        </Button>
                      </div>
                    </div>
                    <div className="relative">
                      <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        type="search"
                        value={pickerQuery}
                        onChange={(e) => setPickerQuery(e.target.value)}
                        placeholder="Find unlinked voters by name, EPIC ID, booth, village..."
                        className="w-full control-radius border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-[#5865F2] focus:outline-none"
                      />
                    </div>
                    <div className="divide-y divide-slate-100 text-xs">
                      {candidateVoters.map((v) => (
                        <div
                          key={v.id}
                          className="flex items-center justify-between py-2"
                        >
                          <div>
                            <p className="font-semibold text-slate-900">
                              {v.voterName} ({v.epicId || "No EPIC"})
                            </p>
                            <p className="text-slate-500">
                              Booth {v.boothNumber} · {v.village}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleAddMember(v.id)}
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            Link
                          </Button>
                        </div>
                      ))}
                    </div>
                  </Card>
                )}
              </>
            )}
          </div>
        </div>
      )}

      <VoterListScannerModal
        open={scannerOpen}
        session={session}
        initialListId={activeList?.id ?? ""}
        onClose={() => setScannerOpen(false)}
        onImported={() => {
          loadAll().catch(() => undefined);
        }}
      />
    </div>
  );
}

export default function VoterListsView() {
  return (
    <TenantGate requiredPermission="view_lists">
      {(session) => <VoterListsInner session={session} />}
    </TenantGate>
  );
}
