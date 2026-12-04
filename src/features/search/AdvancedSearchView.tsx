"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BookmarkPlus,
  Download,
  Filter,
  ListPlus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import type {
  SavedSearchFilter,
  SessionPayload,
  VoterGender,
  VoterListRecord,
  VoterRecord,
  VoterRecordStatus,
} from "@/domain/types";
import { canManageBoothsAndLists } from "@/lib/auth/rbac";
import { boothRepository } from "@/repositories";
import { voterRepository } from "@/repositories";
import { escapeCsvCell } from "@/lib/security/sanitize";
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

function AdvancedSearchInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const searchParams = useSearchParams();
  const { pushToast } = useToast();

  const [freeText, setFreeText] = useState(() => searchParams.get("q") ?? "");
  const [boothNumber, setBoothNumber] = useState("");
  const [village, setVillage] = useState("");
  const [pollingStation, setPollingStation] = useState("");
  const [houseNumber, setHouseNumber] = useState("");
  const [partNumber, setPartNumber] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [gender, setGender] = useState<"" | VoterGender>("");
  const [status, setStatus] = useState<"" | VoterRecordStatus>("");
  const [ageMin, setAgeMin] = useState("");
  const [ageMax, setAgeMax] = useState("");
  const [minCompleteness, setMinCompleteness] = useState("");

  const [presetName, setPresetName] = useState("");
  const [presets, setPresets] = useState<SavedSearchFilter[]>([]);
  const [lists, setLists] = useState<VoterListRecord[]>([]);
  const [targetListId, setTargetListId] = useState("");
  const [results, setResults] = useState<VoterRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const canLinkLists = canManageBoothsAndLists(session.role);

  const buildCriteria = useCallback((): SavedSearchFilter["criteria"] => {
    return {
      boothNumber: boothNumber.trim() || undefined,
      village: village.trim() || undefined,
      pollingStation: pollingStation.trim() || undefined,
      houseNumber: houseNumber.trim() || undefined,
      partNumber: partNumber.trim() || undefined,
      serialNumber: serialNumber.trim() || undefined,
      gender: gender || undefined,
      status: status || undefined,
      ageMin: ageMin ? Number(ageMin) : undefined,
      ageMax: ageMax ? Number(ageMax) : undefined,
      minCompleteness: minCompleteness ? Number(minCompleteness) : undefined,
    };
  }, [
    boothNumber,
    village,
    pollingStation,
    houseNumber,
    partNumber,
    serialNumber,
    gender,
    status,
    ageMin,
    ageMax,
    minCompleteness,
  ]);

  const runSearch = useCallback(async () => {
    const [matched, saved, voterLists] = await Promise.all([
      voterRepository.queryAdvanced(
        session.tenantId,
        buildCriteria(),
        freeText
      ),
      voterRepository.listSavedSearches(session.tenantId),
      boothRepository.listVoterLists(session.tenantId),
    ]);
    setResults(matched);
    setPresets(saved);
    setLists(voterLists);
    setTargetListId((prev) =>
      prev && voterLists.some((l) => l.id === prev)
        ? prev
        : (voterLists[0]?.id ?? "")
    );
    setLoading(false);
  }, [session.tenantId, buildCriteria, freeText]);

  async function handleAddAllToList() {
    if (!targetListId || results.length === 0) return;
    const target = lists.find((l) => l.id === targetListId);
    if (!target) return;
    const merged = Array.from(
      new Set([...target.voterIds, ...results.map((r) => r.id)])
    );
    await boothRepository.updateVoterListMembers(
      session.tenantId,
      target.id,
      merged
    );
    pushToast({
      title: "Linked Search Results to List",
      description: `${results.length} matching voters linked to "${target.name}".`,
      variant: "success",
    });
    await runSearch();
  }

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      if (active) {
        runSearch().catch(() => {
          if (active) setLoading(false);
        });
      }
    }, 150);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [runSearch]);

  async function handleSavePreset(e: React.FormEvent) {
    e.preventDefault();
    try {
      await voterRepository.saveSearch(
        session.tenantId,
        presetName,
        buildCriteria()
      );
      setPresetName("");
      pushToast({ title: "Filter Preset Saved", variant: "success" });
      await runSearch();
    } catch (error) {
      pushToast({
        title: "Could Not Save Preset",
        description: error instanceof Error ? error.message : "Invalid preset",
        variant: "error",
      });
    }
  }

  function applyPreset(preset: SavedSearchFilter) {
    const c = preset.criteria;
    setBoothNumber(c.boothNumber ?? "");
    setVillage(c.village ?? "");
    setPollingStation(c.pollingStation ?? "");
    setHouseNumber(c.houseNumber ?? "");
    setPartNumber(c.partNumber ?? "");
    setSerialNumber(c.serialNumber ?? "");
    setGender(c.gender ?? "");
    setStatus(c.status ?? "");
    setAgeMin(typeof c.ageMin === "number" ? String(c.ageMin) : "");
    setAgeMax(typeof c.ageMax === "number" ? String(c.ageMax) : "");
    setMinCompleteness(
      typeof c.minCompleteness === "number" ? String(c.minCompleteness) : ""
    );
    pushToast({ title: `Applied "${preset.name}"` });
  }

  async function handleDeletePreset(id: string) {
    await voterRepository.deleteSavedSearch(session.tenantId, id);
    await runSearch();
  }

  function clearFilters() {
    setFreeText("");
    setBoothNumber("");
    setVillage("");
    setPollingStation("");
    setHouseNumber("");
    setPartNumber("");
    setSerialNumber("");
    setGender("");
    setStatus("");
    setAgeMin("");
    setAgeMax("");
    setMinCompleteness("");
  }

  function exportFilteredCsv() {
    const headers = [
      "Voter Name",
      "EPIC ID",
      "Relative Name",
      "Relation",
      "Age",
      "Gender",
      "Booth",
      "Part",
      "Serial",
      "Village",
      "Polling Station",
      "House No",
      "Status",
      "Completeness",
    ];
    const lines = [
      headers.map(escapeCsvCell).join(","),
      ...results.map((v) =>
        [
          v.voterName,
          v.epicId ?? "",
          v.relativeName,
          v.relationType,
          v.age ?? "",
          v.gender,
          v.boothNumber,
          v.partNumber,
          v.serialNumber,
          v.village,
          v.pollingStation,
          v.houseNumber,
          v.status,
          `${v.completenessScore}%`,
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
    a.download = `voter-search-results-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Advanced Search &amp; Saved Presets
          </h1>
          <p className="text-sm text-slate-600">
            Multi-criteria filtering across booth, village, polling station, age
            bands, and completeness score.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {canLinkLists && lists.length > 0 && results.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto min-w-0">
              <select
                value={targetListId}
                onChange={(e) => setTargetListId(e.target.value)}
                aria-label="Select voter list"
                className="min-h-9 min-w-0 flex-1 sm:flex-none max-w-full control-radius border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <Button size="sm" variant="outline" onClick={handleAddAllToList}>
                <ListPlus className="h-3.5 w-3.5" />
                Link Matches
              </Button>
            </div>
          )}
          <Button variant="outline" size="sm" onClick={clearFilters}>
            Reset Filters
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={exportFilteredCsv}
            disabled={results.length === 0}
          >
            <Download className="h-4 w-4" />
            Export Filtered CSV ({formatTabularNumber(results.length)})
          </Button>
        </div>
      </div>

      {/* Smart Quick Filters */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-slate-500">Smart Filters:</span>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            clearFilters();
            setAgeMin("18");
            setAgeMax("21");
          }}
        >
          First-Time (18–21)
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            clearFilters();
            setAgeMin("65");
          }}
        >
          Senior Citizens (65+)
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            clearFilters();
            setStatus("active");
          }}
        >
          Pending Verification
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            clearFilters();
            setStatus("flagged_duplicate");
          }}
        >
          Flagged Duplicates
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Filter Builder */}
        <Card className="p-4 sm:p-6 min-w-0 lg:col-span-8 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Filter className="h-4 w-4 text-[#5865F2]" />
            Filter Criteria
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={freeText}
              onChange={(e) => setFreeText(e.target.value)}
              placeholder="Free text: Voter name, relative name, EPIC ID, mobile..."
              className="w-full control-radius border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={boothNumber}
              onChange={(e) => setBoothNumber(e.target.value)}
              placeholder="Booth Number"
              className="control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
            <input
              type="text"
              value={village}
              onChange={(e) => setVillage(e.target.value)}
              placeholder="Village / Locality"
              className="control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
            <input
              type="text"
              value={pollingStation}
              onChange={(e) => setPollingStation(e.target.value)}
              placeholder="Polling Station"
              className="control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
            <input
              type="text"
              value={houseNumber}
              onChange={(e) => setHouseNumber(e.target.value)}
              placeholder="House Number"
              className="control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
            <input
              type="text"
              value={partNumber}
              onChange={(e) => setPartNumber(e.target.value)}
              placeholder="Part Number"
              className="control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
            <input
              type="text"
              value={serialNumber}
              onChange={(e) => setSerialNumber(e.target.value)}
              placeholder="Serial Number"
              className="control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value as "" | VoterGender)}
              className="control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            >
              <option value="">Any Gender</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
              <option value="unspecified">Unspecified</option>
            </select>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as "" | VoterRecordStatus)
              }
              className="control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            >
              <option value="">Any Status</option>
              <option value="active">Active</option>
              <option value="verified">Verified</option>
              <option value="flagged_duplicate">Flagged Duplicate</option>
              <option value="archived">Archived</option>
            </select>
            <input
              type="number"
              min={0}
              max={100}
              value={minCompleteness}
              onChange={(e) => setMinCompleteness(e.target.value)}
              placeholder="Min Completeness %"
              className="control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
            <input
              type="number"
              min={18}
              max={120}
              value={ageMin}
              onChange={(e) => setAgeMin(e.target.value)}
              placeholder="Min Age (e.g. 18)"
              className="control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
            <input
              type="number"
              min={18}
              max={120}
              value={ageMax}
              onChange={(e) => setAgeMax(e.target.value)}
              placeholder="Max Age (e.g. 35)"
              className="control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
          </div>
        </Card>

        {/* Saved Presets */}
        <Card className="p-4 sm:p-6 min-w-0 lg:col-span-4 space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-[#5865F2]" />
            Saved Filter Presets
          </div>

          <form onSubmit={handleSavePreset} className="flex flex-wrap sm:flex-nowrap gap-2">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Preset name..."
              className="min-w-0 flex-1 control-radius border border-slate-200 px-3 py-2 text-xs focus:border-[#5865F2] focus:outline-none"
            />
            <Button type="submit" size="sm" className="shrink-0">
              <BookmarkPlus className="h-3.5 w-3.5" />
              Save
            </Button>
          </form>

          {presets.length === 0 ? (
            <p className="text-xs text-slate-500">
              No saved filter presets yet. Configure filters and save for
              one-click reuse.
            </p>
          ) : (
            <ul className="space-y-2 max-h-60 overflow-y-auto">
              {presets.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-none border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => applyPreset(p)}
                    className="font-semibold text-[#5865F2] hover:underline text-left truncate cursor-pointer"
                  >
                    {p.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePreset(p.id)}
                    aria-label={`Delete preset ${p.name}`}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Results Table */}
      {loading ? (
        <Skeleton className="h-64 rounded-none" />
      ) : results.length === 0 ? (
        <EmptyState
          icon={<Search className="h-6 w-6" />}
          title="No Matching Voters"
          description="Try broadening one or more search criteria."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Voter</th>
                  <th className="px-4 py-3">EPIC ID</th>
                  <th className="px-4 py-3">Booth / Serial</th>
                  <th className="px-4 py-3">Village / House</th>
                  <th className="px-4 py-3">Age / Gender</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {results.slice(0, 200).map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {v.voterName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {v.relationType}: {v.relativeName}
                      </p>
                    </td>
                    <td className="px-4 py-3 tabular-nums-mono text-xs">
                      {v.epicId || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone="brand">Booth {v.boothNumber}</Badge>
                      <span className="ml-2 tabular-nums-mono text-xs text-slate-500">
                        #{v.serialNumber || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {v.village} {v.houseNumber ? `· H#${v.houseNumber}` : ""}
                    </td>
                    <td className="px-4 py-3 tabular-nums-mono text-xs text-slate-700">
                      {v.age ?? "—"} · {v.gender}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          v.status === "verified"
                            ? "success"
                            : v.status === "flagged_duplicate"
                              ? "amber"
                              : "neutral"
                        }
                      >
                        {v.status.replace("_", " ")}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {results.length > 200 && (
            <div className="border-t border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-500">
              Showing first 200 of {formatTabularNumber(results.length)} matches.
              Use CSV export to download all results.
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

export default function AdvancedSearchView() {
  return (
    <TenantGate requiredPermission="view_voters">
      {(session) => <AdvancedSearchInner session={session} />}
    </TenantGate>
  );
}
