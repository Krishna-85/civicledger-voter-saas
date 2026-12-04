"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ClipboardList,
  Copy,
  Download,
  MessageSquarePlus,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type {
  SessionPayload,
  SurveyQuestion,
  SurveyQuestionType,
  SurveyRecord,
  SurveyResponseRecord,
  SurveyStatus,
  VoterRecord,
  WorkerRecord,
} from "@/domain/types";
import { canManageSurveys, canSubmitSurveyResponse } from "@/lib/auth/rbac";
import { escapeCsvCell } from "@/lib/security/sanitize";
import { auditRepository } from "@/repositories";
import { surveyRepository } from "@/repositories";
import { voterRepository } from "@/repositories";
import { workerRepository } from "@/repositories";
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

function SurveyManagementInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const { pushToast } = useToast();
  const canManage = canManageSurveys(session.role);
  const canRespond = canSubmitSurveyResponse(session.role);

  const [surveys, setSurveys] = useState<SurveyRecord[]>([]);
  const [responses, setResponses] = useState<SurveyResponseRecord[]>([]);
  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [activeSurveyId, setActiveSurveyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Builder Modal
  const [builderOpen, setBuilderOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<SurveyStatus>("active");
  const [questions, setQuestions] = useState<SurveyQuestion[]>([
    {
      id: "q1",
      prompt: "Is voter address and booth information verified?",
      type: "yes_no",
      required: true,
    },
  ]);

  // Response Modal
  const [respondSurvey, setRespondSurvey] = useState<SurveyRecord | null>(null);
  const [selectedVoterId, setSelectedVoterId] = useState("");
  const [voterSearch, setVoterSearch] = useState("");
  const [selectedWorkerId, setSelectedWorkerId] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    const [s, r, v, w] = await Promise.all([
      surveyRepository.listByTenant(session.tenantId),
      surveyRepository.listAllResponsesByTenant(session.tenantId),
      voterRepository.listAllByTenant(session.tenantId),
      workerRepository.listByTenant(session.tenantId),
    ]);
    setSurveys(s);
    setResponses(r);
    setVoters(v);
    setWorkers(w);
    setActiveSurveyId((prev) =>
      prev && s.some((x) => x.id === prev) ? prev : (s[0]?.id ?? null)
    );
    setLoading(false);
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      surveyRepository.listByTenant(session.tenantId),
      surveyRepository.listAllResponsesByTenant(session.tenantId),
      voterRepository.listAllByTenant(session.tenantId),
      workerRepository.listByTenant(session.tenantId),
    ])
      .then(([s, r, v, w]) => {
        if (!active) return;
        setSurveys(s);
        setResponses(r);
        setVoters(v);
        setWorkers(w);
        setActiveSurveyId((prev) =>
          prev && s.some((x) => x.id === prev) ? prev : (s[0]?.id ?? null)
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

  const activeSurvey = useMemo(
    () => surveys.find((s) => s.id === activeSurveyId) ?? null,
    [surveys, activeSurveyId]
  );

  const activeResponses = useMemo(() => {
    if (!activeSurvey) return [];
    return responses.filter((r) => r.surveyId === activeSurvey.id);
  }, [responses, activeSurvey]);

  const voterMap = useMemo(() => {
    const map = new Map<string, VoterRecord>();
    for (const v of voters) map.set(v.id, v);
    return map;
  }, [voters]);

  function addQuestion() {
    setQuestions((prev) => [
      ...prev,
      {
        id: `q-${Date.now()}-${prev.length + 1}`,
        prompt: "",
        type: "text",
        required: false,
      },
    ]);
  }

  function updateQuestion(idx: number, patch: Partial<SurveyQuestion>) {
    setQuestions((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, ...patch } : q))
    );
  }

  function removeQuestion(idx: number) {
    setQuestions((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleCreateSurvey(e: React.FormEvent) {
    e.preventDefault();
    try {
      const cleanedQuestions = questions.map((q) => ({
        ...q,
        options:
          q.type === "multiple_choice"
            ? (q.options ?? []).map((o) => o.trim()).filter(Boolean)
            : undefined,
      }));
      const created = await surveyRepository.create(session.tenantId, {
        title,
        description,
        status,
        questions: cleanedQuestions,
        assignedWorkerIds: [],
      });
      await auditRepository.record({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "survey.created",
        entityType: "survey",
        entityId: created.id,
        summary: `Created survey "${created.title}"`,
      });
      setBuilderOpen(false);
      setTitle("");
      setDescription("");
      setActiveSurveyId(created.id);
      pushToast({ title: "Survey Created", variant: "success" });
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Survey Error",
        description:
          error instanceof Error ? error.message : "Could not save survey.",
        variant: "error",
      });
    }
  }

  async function handleStatusChange(survey: SurveyRecord, next: SurveyStatus) {
    await surveyRepository.update(session.tenantId, survey.id, {
      status: next,
    });
    pushToast({ title: `Survey marked ${next}` });
    await loadAll();
  }

  async function handleDuplicateSurvey(survey: SurveyRecord) {
    const created = await surveyRepository.create(session.tenantId, {
      title: `${survey.title} (Copy)`,
      description: survey.description,
      status: "draft",
      questions: survey.questions,
      assignedWorkerIds: survey.assignedWorkerIds,
    });
    setActiveSurveyId(created.id);
    pushToast({ title: "Survey Duplicated as Draft", variant: "success" });
    await loadAll();
  }

  async function handleDeleteSurvey(survey: SurveyRecord) {
    await surveyRepository.deleteSurvey(session.tenantId, survey.id);
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "survey.deleted",
      entityType: "survey",
      entityId: survey.id,
      summary: `Deleted survey "${survey.title}"`,
    });
    pushToast({ title: `Deleted survey "${survey.title}"` });
    await loadAll();
  }

  async function handleSubmitResponse(e: React.FormEvent) {
    e.preventDefault();
    if (!respondSurvey) return;
    try {
      await surveyRepository.submitResponse(session.tenantId, {
        surveyId: respondSurvey.id,
        voterId: selectedVoterId || undefined,
        workerId: selectedWorkerId || undefined,
        answers,
      });
      await auditRepository.record({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "survey.response_submitted",
        entityType: "survey",
        entityId: respondSurvey.id,
        summary: `Submitted response for "${respondSurvey.title}"`,
      });
      setRespondSurvey(null);
      setAnswers({});
      setSelectedVoterId("");
      setSelectedWorkerId("");
      pushToast({ title: "Survey Response Saved", variant: "success" });
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Submission Failed",
        description:
          error instanceof Error ? error.message : "Check required fields.",
        variant: "error",
      });
    }
  }

  function exportSurveyResponsesCsv() {
    if (!activeSurvey) return;
    const headers = [
      "Submitted At",
      "Voter",
      ...activeSurvey.questions.map((q) => q.prompt),
    ];
    const rows = [
      headers.map(escapeCsvCell).join(","),
      ...activeResponses.map((r) =>
        [
          r.submittedAt,
          r.voterId ? (voterMap.get(r.voterId)?.voterName ?? r.voterId) : "—",
          ...activeSurvey.questions.map((q) => r.answers[q.id] ?? ""),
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
    a.download = `survey-${activeSurvey.title.replace(/\s+/g, "-").toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Field Surveys &amp; Data Collection
          </h1>
          <p className="text-sm text-slate-600">
            Build verification questionnaires and capture offline field
            responses linked to tenant voter records.
          </p>
        </div>
        {canManage && (
          <Button onClick={() => setBuilderOpen(true)}>
            <Plus className="h-4 w-4" />
            New Survey
          </Button>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-80 rounded-none" />
      ) : surveys.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No Surveys Created"
          description="Create a structured verification or field survey to collect responses."
          action={
            canManage ? (
              <Button onClick={() => setBuilderOpen(true)}>
                <Plus className="h-4 w-4" />
                Create First Survey
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="p-5 lg:col-span-4 space-y-2.5">
            {surveys.map((s) => {
              const count = responses.filter((r) => r.surveyId === s.id).length;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveSurveyId(s.id)}
                  className={`w-full text-left rounded-none border px-3.5 py-3 transition-colors cursor-pointer ${
                    activeSurvey?.id === s.id
                      ? "border-[#5865F2] bg-[#5865F2]/8"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {s.title}
                    </p>
                    <Badge
                      tone={
                        s.status === "active"
                          ? "success"
                          : s.status === "draft"
                            ? "amber"
                            : "neutral"
                      }
                    >
                      {s.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {s.questions.length} questions ·{" "}
                    {formatTabularNumber(count)} responses
                  </p>
                </button>
              );
            })}
          </Card>

          <div className="lg:col-span-8 space-y-6">
            {activeSurvey && (
              <Card className="p-6 space-y-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {activeSurvey.title}
                    </h2>
                    {activeSurvey.description && (
                      <p className="text-xs text-slate-600 mt-0.5">
                        {activeSurvey.description}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canManage && (
                      <select
                        value={activeSurvey.status}
                        onChange={(e) =>
                          handleStatusChange(
                            activeSurvey,
                            e.target.value as SurveyStatus
                          )
                        }
                        aria-label="Survey status"
                        className="h-9 control-radius border border-slate-200 bg-white px-2.5 text-xs font-medium"
                      >
                        <option value="draft">Draft</option>
                        <option value="active">Active</option>
                        <option value="archived">Archived</option>
                      </select>
                    )}
                    {canRespond && activeSurvey.status !== "archived" && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setAnswers({});
                          setRespondSurvey(activeSurvey);
                        }}
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" />
                        Collect Response
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={activeResponses.length === 0}
                      onClick={exportSurveyResponsesCsv}
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV
                    </Button>
                    {canManage && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDuplicateSurvey(activeSurvey)}
                          title="Duplicate survey template"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDeleteSurvey(activeSurvey)}
                          className="text-red-600 border-red-200 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Questions &amp; Response Breakdown ({activeSurvey.questions.length})
                  </h3>
                  <ol className="space-y-2.5 text-xs">
                    {activeSurvey.questions.map((q, i) => {
                      const breakdown = new Map<string, number>();
                      if (
                        q.type === "yes_no" ||
                        q.type === "multiple_choice"
                      ) {
                        for (const r of activeResponses) {
                          const val = r.answers[q.id]?.trim();
                          if (val) {
                            breakdown.set(val, (breakdown.get(val) ?? 0) + 1);
                          }
                        }
                      }
                      return (
                        <li
                          key={q.id}
                          className="rounded-none border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-800">
                              {i + 1}. {q.prompt}
                            </span>
                            <Badge tone="neutral">
                              {q.type.replace("_", " ")}
                              {q.required ? " · req" : ""}
                            </Badge>
                          </div>
                          {breakdown.size > 0 && activeResponses.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {Array.from(breakdown.entries()).map(
                                ([opt, count]) => (
                                  <span
                                    key={opt}
                                    className="rounded-none bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums-mono"
                                  >
                                    {opt}: {count} (
                                    {Math.round(
                                      (count / activeResponses.length) * 100
                                    )}
                                    %)
                                  </span>
                                )
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </div>

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Recorded Responses ({activeResponses.length})
                  </h3>
                  {activeResponses.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No responses recorded for this survey yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">Submitted</th>
                            <th className="py-2 pr-3">Voter</th>
                            {activeSurvey.questions.map((q) => (
                              <th key={q.id} className="py-2 pr-3">
                                {q.prompt}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {activeResponses.map((r) => (
                            <tr key={r.id}>
                              <td className="py-2 pr-3 tabular-nums-mono text-slate-500 whitespace-nowrap">
                                {new Date(r.submittedAt).toLocaleString(
                                  "en-IN"
                                )}
                              </td>
                              <td className="py-2 pr-3 font-medium text-slate-800">
                                {r.voterId
                                  ? (voterMap.get(r.voterId)?.voterName ??
                                    "Voter")
                                  : "General"}
                              </td>
                              {activeSurvey.questions.map((q) => (
                                <td
                                  key={q.id}
                                  className="py-2 pr-3 text-slate-700"
                                >
                                  {r.answers[q.id] || "—"}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {/* Builder Modal */}
      {builderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
            onClick={() => setBuilderOpen(false)}
          />
          <Card className="relative z-10 w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Create Field Survey
              </h2>
              <button
                type="button"
                onClick={() => setBuilderOpen(false)}
                className="rounded-none p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSurvey} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-600">
                    Survey Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Door-to-Door Roll Verification"
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Initial Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as SurveyStatus)}
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="active">Active</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Description
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Questions
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={addQuestion}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Question
                  </Button>
                </div>
                {questions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="rounded-none border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        required
                        value={q.prompt}
                        onChange={(e) =>
                          updateQuestion(idx, { prompt: e.target.value })
                        }
                        placeholder={`Question ${idx + 1}`}
                        className="flex-1 control-radius border border-slate-200 bg-white px-3 py-1.5 text-sm"
                      />
                      <select
                        value={q.type}
                        onChange={(e) =>
                          updateQuestion(idx, {
                            type: e.target.value as SurveyQuestionType,
                          })
                        }
                        className="control-radius border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="yes_no">Yes / No</option>
                        <option value="text">Text</option>
                        <option value="multiple_choice">Multiple Choice</option>
                        <option value="date">Date</option>
                      </select>
                      {questions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeQuestion(idx)}
                          className="p-1 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {q.type === "multiple_choice" && (
                      <input
                        type="text"
                        value={(q.options ?? []).join(", ")}
                        onChange={(e) =>
                          updateQuestion(idx, {
                            options: e.target.value.split(","),
                          })
                        }
                        placeholder="Comma-separated options (e.g. Verified, Moved, Correction Needed)"
                        className="w-full control-radius border border-slate-200 bg-white px-3 py-1.5 text-xs"
                      />
                    )}
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={q.required}
                        onChange={(e) =>
                          updateQuestion(idx, { required: e.target.checked })
                        }
                      />
                      Required
                    </label>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setBuilderOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit">Save Survey</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Collect Response Modal */}
      {respondSurvey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
            onClick={() => setRespondSurvey(null)}
          />
          <Card className="relative z-10 w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Submit Response: {respondSurvey.title}
              </h2>
              <button
                type="button"
                onClick={() => setRespondSurvey(null)}
                className="rounded-none p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitResponse} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Link Voter (optional)
                  </label>
                  <input
                    type="search"
                    value={voterSearch}
                    onChange={(e) => setVoterSearch(e.target.value)}
                    placeholder="Filter voters by name or booth..."
                    className="mt-1 w-full control-radius border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={selectedVoterId}
                    onChange={(e) => setSelectedVoterId(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="">General / Unlinked</option>
                    {voters
                      .filter((v) => {
                        const q = voterSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          v.normalizedVoterName.includes(q) ||
                          v.boothNumber.toLowerCase().includes(q) ||
                          (v.epicId?.toLowerCase().includes(q) ?? false)
                        );
                      })
                      .slice(0, 200)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.voterName} (Booth {v.boothNumber})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Field Worker (optional)
                  </label>
                  <select
                    value={selectedWorkerId}
                    onChange={(e) => setSelectedWorkerId(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="">Current Operator</option>
                    {workers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {respondSurvey.questions.map((q) => (
                <div key={q.id}>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {q.prompt} {q.required && "*"}
                  </label>
                  {q.type === "yes_no" ? (
                    <select
                      required={q.required}
                      value={answers[q.id] ?? ""}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      className="w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">Select...</option>
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                    </select>
                  ) : q.type === "multiple_choice" ? (
                    <select
                      required={q.required}
                      value={answers[q.id] ?? ""}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      className="w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                    >
                      <option value="">Select option...</option>
                      {(q.options ?? []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={q.type === "date" ? "date" : "text"}
                      required={q.required}
                      value={answers[q.id] ?? ""}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      className="w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                    />
                  )}
                </div>
              ))}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRespondSurvey(null)}
                >
                  Cancel
                </Button>
                <Button type="submit">Submit Response</Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function SurveyManagement() {
  return (
    <TenantGate requiredPermission="field_surveys">
      {(session) => <SurveyManagementInner session={session} />}
    </TenantGate>
  );
}
