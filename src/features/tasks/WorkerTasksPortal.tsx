"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Contact,
  Database,
  ExternalLink,
  ListChecks,
  Play,
  Plus,
  Trash2,
  Users,
  X,
} from "lucide-react";
import type {
  SessionPayload,
  WorkerRecord,
  WorkerTaskPriority,
  WorkerTaskRecord,
  WorkerTaskStatus,
  WorkerTaskType,
} from "@/domain/types";
import { canManageWorkers } from "@/lib/auth/rbac";
import { auditRepository, taskRepository, workerRepository } from "@/repositories";
import { formatTabularNumber } from "@/lib/utils";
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

const PRIORITY_TONE: Record<
  WorkerTaskPriority,
  "neutral" | "brand" | "amber" | "danger"
> = {
  low: "neutral",
  medium: "brand",
  high: "amber",
  urgent: "danger",
};

const STATUS_TONE: Record<WorkerTaskStatus, "neutral" | "brand" | "success"> = {
  pending: "neutral",
  in_progress: "brand",
  completed: "success",
};

const TASK_TYPE_LABELS: Record<WorkerTaskType, string> = {
  voter_verification: "Voter Verification",
  slip_distribution: "Slip Distribution",
  contact_outreach: "Contact Outreach",
  survey: "Field Survey",
  general: "General Task",
};

function WorkerTasksPortalInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const { pushToast } = useToast();
  const isManager = canManageWorkers(session.role);

  const [tasks, setTasks] = useState<WorkerTaskRecord[]>([]);
  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<"" | WorkerTaskStatus>("");
  const [workerFilter, setWorkerFilter] = useState("");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [countDrafts, setCountDrafts] = useState<Record<string, string>>({});

  // Manager task assignment modal state
  const [assignOpen, setAssignOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [taskType, setTaskType] =
    useState<WorkerTaskType>("voter_verification");
  const [priority, setPriority] = useState<WorkerTaskPriority>("medium");
  const [assignedWorkerId, setAssignedWorkerId] = useState("");
  const [assignedBoothNumber, setAssignedBoothNumber] = useState("");
  const [targetCount, setTargetCount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    const [taskList, workerList] = await Promise.all([
      taskRepository.listByTenant(
        session.tenantId,
        session.role === "field_worker" ? session.email : undefined
      ),
      workerRepository.listByTenant(session.tenantId).catch(() => []),
    ]);
    setTasks(taskList);
    setWorkers(workerList);
    setAssignedWorkerId((prev) =>
      prev && workerList.some((w) => w.id === prev)
        ? prev
        : (workerList[0]?.id ?? "")
    );
    setLoading(false);
  }, [session.email, session.role, session.tenantId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      taskRepository.listByTenant(
        session.tenantId,
        session.role === "field_worker" ? session.email : undefined
      ),
      workerRepository.listByTenant(session.tenantId).catch(() => []),
    ])
      .then(([taskList, workerList]) => {
        if (!active) return;
        setTasks(taskList);
        setWorkers(workerList);
        setAssignedWorkerId(workerList[0]?.id ?? "");
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.email, session.role, session.tenantId]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (statusFilter && t.status !== statusFilter) return false;
      if (workerFilter && t.assignedWorkerId !== workerFilter) return false;
      return true;
    });
  }, [tasks, statusFilter, workerFilter]);

  const counts = useMemo(
    () => ({
      total: tasks.length,
      pending: tasks.filter((t) => t.status === "pending").length,
      inProgress: tasks.filter((t) => t.status === "in_progress").length,
      completed: tasks.filter((t) => t.status === "completed").length,
    }),
    [tasks]
  );

  async function handleUpdateStatus(
    task: WorkerTaskRecord,
    nextStatus: WorkerTaskStatus
  ) {
    try {
      const noteText =
        noteDrafts[task.id] !== undefined
          ? noteDrafts[task.id]
          : task.workerNotes;
      const countText = countDrafts[task.id];
      const parsedCount =
        countText !== undefined && countText.trim() !== ""
          ? Number(countText)
          : undefined;

      await taskRepository.updateWorkerProgress(
        session.tenantId,
        task.id,
        {
          status: nextStatus,
          completedCount:
            typeof parsedCount === "number" && !Number.isNaN(parsedCount)
              ? Math.max(0, Math.trunc(parsedCount))
              : undefined,
          workerNotes: noteText,
        },
        session.email
      );

      await auditRepository
        .record({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action:
            nextStatus === "completed" ? "task.completed" : "task.updated",
          entityType: "task",
          entityId: task.id,
          summary: `${session.displayName} marked "${task.title}" as ${nextStatus.replace("_", " ")}`,
        })
        .catch(() => undefined);

      pushToast({
        title: `Task ${nextStatus.replace("_", " ")}`,
        variant: "success",
      });
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Update Failed",
        description:
          error instanceof Error ? error.message : "Could not update task.",
        variant: "error",
      });
    }
  }

  async function handleAssignTask(e: React.FormEvent) {
    e.preventDefault();
    const worker = workers.find((w) => w.id === assignedWorkerId);
    if (!worker) {
      pushToast({ title: "Select a Worker", variant: "error" });
      return;
    }
    setSaving(true);
    try {
      const created = await taskRepository.create(
        session.tenantId,
        {
          title,
          description,
          taskType,
          priority,
          status: "pending",
          assignedWorkerId: worker.id,
          assignedWorkerName: worker.name,
          assignedWorkerEmail: worker.email,
          assignedBoothNumber:
            assignedBoothNumber.trim() ||
            worker.assignedBoothNumbers[0] ||
            "",
          targetCount: targetCount ? Number(targetCount) : undefined,
          completedCount: 0,
          dueDate,
          workerNotes: "",
        },
        session
      );
      await auditRepository
        .record({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "task.assigned",
          entityType: "task",
          entityId: created.id,
          summary: `Assigned "${created.title}" to ${worker.name}`,
        })
        .catch(() => undefined);

      setTitle("");
      setDescription("");
      setAssignedBoothNumber("");
      setTargetCount("");
      setDueDate("");
      setAssignOpen(false);
      pushToast({
        title: `Task Assigned to ${worker.name}`,
        variant: "success",
      });
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Assign Failed",
        description:
          error instanceof Error ? error.message : "Could not assign task.",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTask(task: WorkerTaskRecord) {
    if (!isManager) return;
    await taskRepository.delete(session.tenantId, task.id);
    pushToast({ title: `Deleted "${task.title}"` });
    await loadAll();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isManager ? "Team Task Board" : "My Field Tasks"}
          </h1>
          <p className="text-sm text-slate-600">
            {isManager
              ? "Assign booth & outreach tasks to your team and monitor real-time completion."
              : "View tasks assigned by your admin, update field progress, and jump directly to voter lists or contacts."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/app/contacts"
            className="inline-flex h-9 items-center gap-1.5 control-radius border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Contact className="h-3.5 w-3.5 text-[#5865F2]" />
            All Contacts
          </Link>
          <Link
            href="/app/voters"
            className="inline-flex h-9 items-center gap-1.5 control-radius border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Database className="h-3.5 w-3.5 text-emerald-600" />
            Voter Roll
          </Link>
          <Link
            href="/app/lists"
            className="inline-flex h-9 items-center gap-1.5 control-radius border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ListChecks className="h-3.5 w-3.5 text-amber-600" />
            Voter Lists
          </Link>
          {isManager && workers.length > 0 && (
            <Button onClick={() => setAssignOpen(true)}>
              <Plus className="h-4 w-4" />
              Assign Task
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Total Tasks</p>
          <p className="mt-1 tabular-nums-mono text-2xl font-bold text-slate-900">
            {formatTabularNumber(counts.total)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Pending</p>
          <p className="mt-1 tabular-nums-mono text-2xl font-bold text-amber-600">
            {formatTabularNumber(counts.pending)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">In Progress</p>
          <p className="mt-1 tabular-nums-mono text-2xl font-bold text-[#5865F2]">
            {formatTabularNumber(counts.inProgress)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Completed</p>
          <p className="mt-1 tabular-nums-mono text-2xl font-bold text-emerald-700">
            {formatTabularNumber(counts.completed)}
          </p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["", "All"],
              ["pending", "Pending"],
              ["in_progress", "In Progress"],
              ["completed", "Completed"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`rounded-none px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                statusFilter === val
                  ? "bg-[#5865F2] text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {isManager && workers.length > 0 && (
          <select
            value={workerFilter}
            onChange={(e) => setWorkerFilter(e.target.value)}
            aria-label="Filter by Worker"
            className="control-radius border border-slate-200 bg-white px-3 py-1.5 text-xs"
          >
            <option value="">All Team Members</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        )}
      </Card>

      {/* Tasks List */}
      {loading ? (
        <Skeleton className="h-80 rounded-none" />
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="h-6 w-6" />}
          title={
            isManager
              ? "No Tasks Assigned Yet"
              : "No Tasks Assigned to You Yet"
          }
          description={
            isManager
              ? "Assign voter verification, slip delivery, or contact outreach tasks to your team."
              : "You can still view all shared Contacts, Voter Roll, and Voter Lists using the shortcuts above."
          }
          action={
            isManager && workers.length > 0 ? (
              <Button onClick={() => setAssignOpen(true)}>
                <Plus className="h-4 w-4" />
                Assign First Task
              </Button>
            ) : isManager ? (
              <Link href="/app/workers">
                <Button>
                  <Users className="h-4 w-4" />
                  Create Worker First
                </Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filteredTasks.map((task) => {
            const pct =
              task.targetCount && task.targetCount > 0
                ? Math.min(
                    100,
                    Math.round(
                      ((task.completedCount ?? 0) / task.targetCount) * 100
                    )
                  )
                : task.status === "completed"
                  ? 100
                  : task.status === "in_progress"
                    ? 50
                    : 0;

            return (
              <Card key={task.id} className="p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={PRIORITY_TONE[task.priority]}>
                        {task.priority.toUpperCase()}
                      </Badge>
                      <Badge tone={STATUS_TONE[task.status]}>
                        {task.status.replace("_", " ")}
                      </Badge>
                      <Badge tone="neutral">
                        {TASK_TYPE_LABELS[task.taskType]}
                      </Badge>
                      {task.assignedBoothNumber && (
                        <Badge tone="brand">
                          Booth {task.assignedBoothNumber}
                        </Badge>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-slate-900">
                      {task.title}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Assigned to <strong>{task.assignedWorkerName}</strong>
                      {task.dueDate ? ` · Due ${task.dueDate}` : ""}
                    </p>
                  </div>
                  {isManager && (
                    <button
                      type="button"
                      onClick={() => handleDeleteTask(task)}
                      aria-label={`Delete ${task.title}`}
                      className="rounded-none p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {task.description && (
                  <p className="rounded-none bg-slate-50 border border-slate-100 px-3 py-2 text-xs text-slate-700">
                    {task.description}
                  </p>
                )}

                <ShimmerProgress
                  value={pct}
                  label={
                    task.targetCount
                      ? `Progress: ${task.completedCount ?? 0} / ${task.targetCount}`
                      : "Task Progress"
                  }
                />

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {task.targetCount !== undefined && task.targetCount > 0 && (
                    <div>
                      <label className="block text-[10px] font-semibold uppercase text-slate-500">
                        Done Count
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={task.targetCount * 2}
                        value={
                          countDrafts[task.id] ??
                          String(task.completedCount ?? 0)
                        }
                        onChange={(e) =>
                          setCountDrafts((prev) => ({
                            ...prev,
                            [task.id]: e.target.value,
                          }))
                        }
                        className="mt-1 w-full control-radius border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  )}
                  <div
                    className={
                      task.targetCount && task.targetCount > 0
                        ? "sm:col-span-2"
                        : "sm:col-span-3"
                    }
                  >
                    <label className="block text-[10px] font-semibold uppercase text-slate-500">
                      Field Update Note
                    </label>
                    <input
                      type="text"
                      value={
                        noteDrafts[task.id] ?? task.workerNotes ?? ""
                      }
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({
                          ...prev,
                          [task.id]: e.target.value,
                        }))
                      }
                      placeholder="Add progress update or remarks..."
                      className="mt-1 w-full control-radius border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {task.assignedBoothNumber && (
                      <Link
                        href={`/app/voters?booth=${encodeURIComponent(task.assignedBoothNumber)}`}
                        className="inline-flex h-8 items-center gap-1 rounded-none border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#5865F2] hover:bg-slate-50"
                      >
                        Open Booth Voters
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {task.status === "pending" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleUpdateStatus(task, "in_progress")}
                      >
                        <Play className="h-3.5 w-3.5" />
                        Start
                      </Button>
                    )}
                    {task.status === "in_progress" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleUpdateStatus(task, "in_progress")}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        Save Note
                      </Button>
                    )}
                    {task.status !== "completed" ? (
                      <Button
                        size="sm"
                        variant="success"
                        onClick={() => handleUpdateStatus(task, "completed")}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mark Completed
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleUpdateStatus(task, "in_progress")}
                      >
                        Reopen
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Assign Task Modal */}
      {assignOpen && isManager && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
            onClick={() => setAssignOpen(false)}
          />
          <Card className="relative z-10 w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Assign Task to Worker
              </h2>
              <button
                type="button"
                onClick={() => setAssignOpen(false)}
                className="rounded-none p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleAssignTask} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Distribute polling slips in Booth 101"
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Assign Worker *
                  </label>
                  <select
                    required
                    value={assignedWorkerId}
                    onChange={(e) => setAssignedWorkerId(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    {workers.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.role.replace("_", " ")})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Task Type
                  </label>
                  <select
                    value={taskType}
                    onChange={(e) =>
                      setTaskType(e.target.value as WorkerTaskType)
                    }
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="voter_verification">
                      Voter Verification
                    </option>
                    <option value="slip_distribution">Slip Distribution</option>
                    <option value="contact_outreach">Contact Outreach</option>
                    <option value="survey">Field Survey</option>
                    <option value="general">General Task</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Priority
                  </label>
                  <select
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as WorkerTaskPriority)
                    }
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Booth #
                  </label>
                  <input
                    type="text"
                    value={assignedBoothNumber}
                    onChange={(e) => setAssignedBoothNumber(e.target.value)}
                    placeholder="e.g. 101"
                    className="mt-1 w-full control-radius border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Target Count
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={targetCount}
                    onChange={(e) => setTargetCount(e.target.value)}
                    placeholder="e.g. 50"
                    className="mt-1 w-full control-radius border border-slate-200 px-2.5 py-2 text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Due Date
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Instructions
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Instructions for the field worker..."
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAssignOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Assigning..." : "Assign Task"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function WorkerTasksPortal() {
  return (
    <TenantGate>
      {(session) => <WorkerTasksPortalInner session={session} />}
    </TenantGate>
  );
}
