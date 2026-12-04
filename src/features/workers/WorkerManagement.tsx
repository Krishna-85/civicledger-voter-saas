"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  ClipboardList,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  MessageCircle,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import type {
  AuditLogRecord,
  SessionPayload,
  SurveyResponseRecord,
  VoterRecord,
  WorkerPermissionKey,
  WorkerRecord,
  WorkerTaskPriority,
  WorkerTaskRecord,
  WorkerTaskType,
} from "@/domain/types";
import {
  ALL_WORKER_PERMISSIONS,
  canManageWorkers,
  DEFAULT_FIELD_WORKER_PERMISSIONS,
  getEffectiveWorkerPermissions,
  WORKER_PERMISSION_DEFINITIONS,
  WORKER_PERMISSION_PRESETS,
} from "@/lib/auth/rbac";
import { openWhatsAppShare } from "@/lib/export-share";
import {
  auditRepository,
  surveyRepository,
  taskRepository,
  voterRepository,
  workerRepository,
} from "@/repositories";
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

function generateWorkerPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#";
  const bytes = new Uint32Array(10);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * chars.length);
    }
  }
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

const TASK_TYPE_LABELS: Record<WorkerTaskType, string> = {
  voter_verification: "Voter Verification",
  slip_distribution: "Slip Distribution",
  contact_outreach: "Contact Outreach",
  survey: "Field Survey",
  general: "General Field Task",
};

function WorkerManagementInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const { pushToast } = useToast();
  const canManage = canManageWorkers(session.role);

  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [voters, setVoters] = useState<VoterRecord[]>([]);
  const [responses, setResponses] = useState<SurveyResponseRecord[]>([]);
  const [tasks, setTasks] = useState<WorkerTaskRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<"team" | "tasks" | "activity">(
    "team"
  );
  const [taskFilterWorker, setTaskFilterWorker] = useState("all");
  const [taskFilterStatus, setTaskFilterStatus] = useState("all");

  const [issuedCreds, setIssuedCreds] = useState<{
    name: string;
    email: string;
    password: string;
    phone?: string;
    actionLabel: string;
  } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WorkerRecord | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<"client_manager" | "field_worker">(
    "field_worker"
  );
  const [assignedArea, setAssignedArea] = useState("");
  const [boothsCsv, setBoothsCsv] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<
    WorkerPermissionKey[]
  >(DEFAULT_FIELD_WORKER_PERMISSIONS);
  const [createLogin, setCreateLogin] = useState(true);
  const [tempPassword, setTempPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskWorkerEmail, setTaskWorkerEmail] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskType, setTaskType] =
    useState<WorkerTaskType>("voter_verification");
  const [taskPriority, setTaskPriority] =
    useState<WorkerTaskPriority>("medium");
  const [taskBoothNo, setTaskBoothNo] = useState("");
  const [taskTargetCount, setTaskTargetCount] = useState("50");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [savingTask, setSavingTask] = useState(false);

  const loadWorkers = useCallback(async () => {
    const [list, v, r, t, logs] = await Promise.all([
      workerRepository.listByTenant(session.tenantId).catch(() => []),
      voterRepository.listAllByTenant(session.tenantId).catch(() => []),
      surveyRepository
        .listAllResponsesByTenant(session.tenantId)
        .catch(() => []),
      taskRepository.listByTenant(session.tenantId).catch(() => []),
      auditRepository.listByTenant(session.tenantId, 30).catch(() => []),
    ]);
    setWorkers(list);
    setVoters(v);
    setResponses(r);
    setTasks(t);
    setAuditLogs(logs);
    setLoading(false);
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      workerRepository.listByTenant(session.tenantId).catch(() => []),
      voterRepository.listAllByTenant(session.tenantId).catch(() => []),
      surveyRepository
        .listAllResponsesByTenant(session.tenantId)
        .catch(() => []),
      taskRepository.listByTenant(session.tenantId).catch(() => []),
      auditRepository.listByTenant(session.tenantId, 30).catch(() => []),
    ])
      .then(([list, v, r, t, logs]) => {
        if (!active) return;
        setWorkers(list);
        setVoters(v);
        setResponses(r);
        setTasks(t);
        setAuditLogs(logs);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId]);

  const scorecardByWorker = useMemo(() => {
    const map = new Map<
      string,
      {
        assignedVoters: number;
        responses: number;
        openTasks: number;
        completedTasks: number;
      }
    >();
    for (const w of workers) {
      const boothSet = new Set(w.assignedBoothNumbers);
      const assignedVoters =
        boothSet.size > 0
          ? voters.filter((v) => boothSet.has(v.boothNumber)).length
          : 0;
      const respCount = responses.filter((r) => r.workerId === w.id).length;
      const workerTasks = tasks.filter(
        (t) => t.assignedWorkerEmail.toLowerCase() === w.email.toLowerCase()
      );
      const openTasks = workerTasks.filter(
        (t) => t.status === "pending" || t.status === "in_progress"
      ).length;
      const completedTasks = workerTasks.filter(
        (t) => t.status === "completed"
      ).length;
      map.set(w.id, {
        assignedVoters,
        responses: respCount,
        openTasks,
        completedTasks,
      });
    }
    return map;
  }, [workers, voters, responses, tasks]);

  const oversightStats = useMemo(() => {
    const activeWorkers = workers.filter((w) => w.status === "active").length;
    const openTasks = tasks.filter(
      (t) => t.status === "pending" || t.status === "in_progress"
    );
    const inProgressCount = tasks.filter(
      (t) => t.status === "in_progress"
    ).length;
    const completedCount = tasks.filter((t) => t.status === "completed").length;
    return {
      totalWorkers: workers.length,
      activeWorkers,
      openTasksCount: openTasks.length,
      inProgressCount,
      completedCount,
    };
  }, [workers, tasks]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (
        taskFilterWorker !== "all" &&
        t.assignedWorkerEmail.toLowerCase() !== taskFilterWorker.toLowerCase()
      ) {
        return false;
      }
      if (taskFilterStatus !== "all" && t.status !== taskFilterStatus) {
        return false;
      }
      return true;
    });
  }, [tasks, taskFilterWorker, taskFilterStatus]);

  function openCreate() {
    setEditing(null);
    setName("");
    setEmail("");
    setPhone("");
    setRole("field_worker");
    setAssignedArea("");
    setBoothsCsv("");
    setSelectedPermissions(DEFAULT_FIELD_WORKER_PERMISSIONS);
    setCreateLogin(true);
    setTempPassword(generateWorkerPassword());
    setShowPassword(true);
    setModalOpen(true);
  }

  function openEdit(w: WorkerRecord) {
    setEditing(w);
    setName(w.name);
    setEmail(w.email);
    setPhone(w.phone ?? "");
    setRole(w.role);
    setAssignedArea(w.assignedArea);
    setBoothsCsv(w.assignedBoothNumbers.join(", "));
    setSelectedPermissions(getEffectiveWorkerPermissions(w.role, w.permissions));
    setCreateLogin(false);
    setTempPassword("");
    setShowPassword(false);
    setModalOpen(true);
  }

  function togglePermissionKey(key: WorkerPermissionKey) {
    setSelectedPermissions((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  }

  function openTaskModal(preselectedWorker?: WorkerRecord) {
    const defaultWorker =
      preselectedWorker?.email ||
      workers.find((w) => w.status === "active")?.email ||
      workers[0]?.email ||
      "";
    setTaskWorkerEmail(defaultWorker);
    setTaskTitle("");
    setTaskDescription("");
    setTaskType("voter_verification");
    setTaskPriority("medium");
    setTaskBoothNo(preselectedWorker?.assignedBoothNumbers[0] ?? "");
    setTaskTargetCount("50");
    setTaskDueDate("");
    setTaskModalOpen(true);
  }

  async function copyCredentialsToClipboard(creds: {
    name: string;
    email: string;
    password: string;
  }) {
    const loginUrl =
      typeof window !== "undefined" ? `${window.location.origin}/login` : "/login";
    const text = `CivicLedger Worker Login\nName: ${creds.name}\nPortal: ${loginUrl}\nEmail: ${creds.email}\nPassword: ${creds.password}`;
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ title: "Credentials copied", variant: "success" });
    } catch {
      pushToast({ title: "Copy manually from box", variant: "default" });
    }
  }

  function shareCredentialsOnWhatsApp(creds: {
    name: string;
    email: string;
    password: string;
    phone?: string;
  }) {
    const loginUrl =
      typeof window !== "undefined" ? `${window.location.origin}/login` : "/login";
    const message = [
      `Namaste ${creds.name},`,
      `Your CivicLedger Field Worker account is ready.`,
      `Login URL: ${loginUrl}`,
      `Email: ${creds.email}`,
      `Password: ${creds.password}`,
      `Please sign in to view your booth tasks, contacts, and voter lists.`,
    ].join("\n");
    openWhatsAppShare(message, creds.phone);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const assignedBoothNumbers = boothsCsv
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      if (editing) {
        const updated = await workerRepository.update(
          session.tenantId,
          editing.id,
          {
            name,
            email,
            phone,
            role,
            assignedArea,
            assignedBoothNumbers,
            permissions: selectedPermissions,
            status: editing.status,
          }
        );
        const trimmedReset = tempPassword.trim();
        if (trimmedReset) {
          await workerRepository.resetWorkerPassword(
            session.tenantId,
            editing.id,
            trimmedReset
          );
          setIssuedCreds({
            name: updated.name,
            email: updated.email,
            password: trimmedReset,
            phone: updated.phone,
            actionLabel: "Password Reset Credentials",
          });
        }
        await auditRepository.record({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "worker.updated",
          entityType: "worker",
          entityId: updated.id,
          summary: `Updated team member "${updated.name}" (${updated.role})`,
        });
        pushToast({ title: "Team Member Updated", variant: "success" });
      } else {
        const input = {
          name,
          email,
          phone,
          role,
          assignedArea,
          assignedBoothNumbers,
          permissions: selectedPermissions,
          status: "active" as const,
        };
        const trimmedPass = tempPassword.trim();
        const created = createLogin
          ? await workerRepository.createWithLoginAccount(
              session.tenantId,
              input,
              trimmedPass
            )
          : await workerRepository.create(session.tenantId, input);
        if (createLogin && trimmedPass) {
          setIssuedCreds({
            name: created.name,
            email: created.email,
            password: trimmedPass,
            phone: created.phone,
            actionLabel: "New Worker Login Created",
          });
        }
        await auditRepository.record({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "worker.created",
          entityType: "worker",
          entityId: created.id,
          summary: `Added ${created.role} "${created.name}" (${created.email})`,
        });
        pushToast({
          title: "Worker Registered",
          description: createLogin
            ? "Login credentials provisioned and ready to share."
            : undefined,
          variant: "success",
        });
      }
      setModalOpen(false);
      await loadWorkers();
    } catch (error) {
      pushToast({
        title: "Save Failed",
        description:
          error instanceof Error ? error.message : "Could not save worker.",
        variant: "error",
      });
    }
  }

  async function handleSaveTask(e: React.FormEvent) {
    e.preventDefault();
    const targetWorker = workers.find(
      (w) => w.email.toLowerCase() === taskWorkerEmail.toLowerCase()
    );
    if (!targetWorker) {
      pushToast({ title: "Select a valid team member", variant: "error" });
      return;
    }
    setSavingTask(true);
    try {
      const targetCountNum = Number(taskTargetCount);
      const created = await taskRepository.create(
        session.tenantId,
        {
          assignedWorkerId: targetWorker.id,
          assignedWorkerName: targetWorker.name,
          assignedWorkerEmail: targetWorker.email,
          title: taskTitle,
          description: taskDescription || undefined,
          taskType,
          priority: taskPriority,
          status: "pending",
          assignedBoothNumber: taskBoothNo || undefined,
          dueDate: taskDueDate || undefined,
          targetCount:
            Number.isFinite(targetCountNum) && targetCountNum > 0
              ? targetCountNum
              : undefined,
        },
        {
          userId: session.userId,
          displayName: session.displayName,
        }
      );
      await auditRepository.record({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "task.assigned",
        entityType: "task",
        entityId: created.id,
        summary: `Assigned "${created.title}" to ${targetWorker.name} (${targetWorker.email})`,
      });
      pushToast({
        title: "Task Assigned",
        description: `Sent to ${targetWorker.name}.`,
        variant: "success",
      });
      setTaskModalOpen(false);
      setActiveTab("tasks");
      await loadWorkers();
    } catch (error) {
      pushToast({
        title: "Task Creation Failed",
        description:
          error instanceof Error ? error.message : "Could not assign task.",
        variant: "error",
      });
    } finally {
      setSavingTask(false);
    }
  }

  async function handleToggleTaskStatus(task: WorkerTaskRecord) {
    const nextStatus = task.status === "completed" ? "in_progress" : "completed";
    await taskRepository.update(session.tenantId, task.id, {
      status: nextStatus,
      completedCount:
        nextStatus === "completed" && task.targetCount
          ? Math.max(task.completedCount ?? 0, task.targetCount)
          : task.completedCount,
    });
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "task.status_changed",
      entityType: "task",
      entityId: task.id,
      summary: `Admin marked "${task.title}" as ${nextStatus}`,
    });
    pushToast({ title: `Task marked ${nextStatus.replace("_", " ")}` });
    await loadWorkers();
  }

  async function handleDeleteTask(task: WorkerTaskRecord) {
    await taskRepository.delete(session.tenantId, task.id);
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "task.deleted",
      entityType: "task",
      entityId: task.id,
      summary: `Deleted task "${task.title}"`,
    });
    pushToast({ title: "Task removed" });
    await loadWorkers();
  }

  async function handleToggleStatus(w: WorkerRecord) {
    const next = w.status === "active" ? "inactive" : "active";
    await workerRepository.setStatus(session.tenantId, w.id, next);
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "worker.status_changed",
      entityType: "worker",
      entityId: w.id,
      summary: `Set "${w.name}" status to ${next}`,
    });
    pushToast({ title: `${w.name} marked ${next}` });
    await loadWorkers();
  }

  async function handleDeleteWorker(w: WorkerRecord) {
    await workerRepository.deleteWorker(session.tenantId, w.id);
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "worker.deleted",
      entityType: "worker",
      entityId: w.id,
      summary: `Removed team member "${w.name}" (${w.email})`,
    });
    pushToast({ title: `Removed ${w.name}` });
    await loadWorkers();
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Worker Management, Credentials &amp; Oversight
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Create email &amp; password logins for workers, assign booth tasks,
            and monitor live progress &amp; workspace activity.
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => openTaskModal()}
              disabled={workers.length === 0}
            >
              <ClipboardList className="h-4 w-4" />
              Assign Task
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add Team Member
            </Button>
          </div>
        )}
      </div>

      {/* Oversight KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Team Members
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white">
            {formatTabularNumber(oversightStats.totalWorkers)}
          </p>
          <p className="text-xs text-emerald-600">
            {oversightStats.activeWorkers} active logins
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Open Tasks
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white">
            {formatTabularNumber(oversightStats.openTasksCount)}
          </p>
          <p className="text-xs text-indigo-600">
            {oversightStats.inProgressCount} in progress
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Completed Tasks
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white">
            {formatTabularNumber(oversightStats.completedCount)}
          </p>
          <p className="text-xs text-slate-500">
            Verified across booths
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Activity Events
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white">
            {formatTabularNumber(auditLogs.length)}
          </p>
          <p className="text-xs text-slate-500">
            Recent team audit trail
          </p>
        </Card>
      </div>

      {/* Issued Worker Credentials Ready Banner */}
      {issuedCreds && (
        <Card className="border-emerald-300 bg-emerald-50/70 p-5 dark:border-emerald-800 dark:bg-emerald-950/30">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                <h2 className="font-semibold text-emerald-950 dark:text-emerald-200">
                  {issuedCreds.actionLabel}: {issuedCreds.name}
                </h2>
              </div>
              <p className="text-xs text-emerald-900/80 dark:text-emerald-300">
                Share these credentials securely with the worker so they can log in at{" "}
                <span className="font-mono font-semibold">/login</span>. Workers can view shared contacts, voter database, voter lists, and their assigned tasks.
              </p>
              <div className="mt-2 flex flex-wrap gap-3 rounded-none border border-emerald-200 bg-white/90 px-3 py-2 text-xs font-mono text-slate-800 dark:border-emerald-900 dark:bg-slate-950 dark:text-slate-200">
                <span>
                  Email: <strong>{issuedCreds.email}</strong>
                </span>
                <span>
                  Password: <strong>{issuedCreds.password}</strong>
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void copyCredentialsToClipboard(issuedCreds)}
              >
                <Copy className="h-3.5 w-3.5" />
                Copy
              </Button>
              <Button
                size="sm"
                onClick={() => shareCredentialsOnWhatsApp(issuedCreds)}
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp
              </Button>
              <button
                type="button"
                onClick={() => setIssuedCreds(null)}
                className="rounded-none p-1.5 text-slate-500 hover:bg-emerald-100"
                aria-label="Dismiss credentials banner"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* RBAC Matrix Reference */}
      <Card className="p-4 bg-slate-50/80 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
            <Shield className="h-4 w-4 text-[#5865F2]" />
            Workspace RBAC Policy:
          </span>
          <Badge tone="brand">{session.role.replace("_", " ")}</Badge>
          <span className="text-slate-600 dark:text-slate-400">
            Field Workers can view shared Contacts, Voter Database &amp; Lists, add voters/contacts, and update assigned tasks — while Team Management, Billing &amp; Backups stay protected for Admins.
          </span>
        </div>
      </Card>

      {/* Oversight Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("team")}
            className={`inline-flex items-center gap-2 rounded-none px-4 py-2 text-sm font-semibold transition ${
              activeTab === "team"
                ? "bg-slate-900 text-white dark:bg-indigo-600"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            <Users className="h-4 w-4" />
            Team &amp; Credentials ({workers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("tasks")}
            className={`inline-flex items-center gap-2 rounded-none px-4 py-2 text-sm font-semibold transition ${
              activeTab === "tasks"
                ? "bg-slate-900 text-white dark:bg-indigo-600"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            <ClipboardList className="h-4 w-4" />
            Task Board ({tasks.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("activity")}
            className={`inline-flex items-center gap-2 rounded-none px-4 py-2 text-sm font-semibold transition ${
              activeTab === "activity"
                ? "bg-slate-900 text-white dark:bg-indigo-600"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            <Activity className="h-4 w-4" />
            Live Oversight Log ({auditLogs.length})
          </button>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={() => void loadWorkers()}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {loading ? (
        <Skeleton className="h-72 rounded-none" />
      ) : activeTab === "team" ? (
        workers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No Team Members Registered"
            description="Create a Field Worker login with email and password so they can access contacts, voter lists, and assigned tasks."
            action={
              canManage ? (
                <Button onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  Add First Worker
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Member</th>
                    <th className="px-4 py-3">RBAC Role</th>
                    <th className="px-4 py-3">Assigned Area &amp; Booths</th>
                    <th className="px-4 py-3">Tasks &amp; Workload</th>
                    <th className="px-4 py-3">Status</th>
                    {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {workers.map((w) => {
                    const score = scorecardByWorker.get(w.id) ?? {
                      assignedVoters: 0,
                      responses: 0,
                      openTasks: 0,
                      completedTasks: 0,
                    };
                    return (
                      <tr key={w.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {w.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {w.email} {w.phone ? `· ${w.phone}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="space-y-1">
                            <Badge
                              tone={w.role === "client_manager" ? "brand" : "neutral"}
                            >
                              {w.role.replace("_", " ")}
                            </Badge>
                            <p className="text-[11px] text-slate-500">
                              {
                                getEffectiveWorkerPermissions(
                                  w.role,
                                  w.permissions
                                ).length
                              }{" "}
                              / {ALL_WORKER_PERMISSIONS.length} features enabled
                            </p>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">
                          <p className="font-medium">{w.assignedArea}</p>
                          <p className="text-slate-500">
                            Booths:{" "}
                            {w.assignedBoothNumbers.length > 0
                              ? w.assignedBoothNumbers.join(", ")
                              : "All / Unassigned"}
                          </p>
                        </td>
                        <td className="px-4 py-3 tabular-nums-mono text-xs text-slate-700 dark:text-slate-300">
                          <p className="font-medium">
                            {score.openTasks} open · {score.completedTasks} done tasks
                          </p>
                          <p className="text-slate-500">
                            {formatTabularNumber(score.assignedVoters)} voters ·{" "}
                            {formatTabularNumber(score.responses)} surveys
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={w.status === "active" ? "success" : "danger"}
                          >
                            {w.status === "active" ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <UserX className="h-3 w-3" />
                            )}
                            {w.status}
                          </Badge>
                        </td>
                        {canManage && (
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => openTaskModal(w)}
                              >
                                <ClipboardList className="h-3.5 w-3.5" />
                                Task
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openEdit(w)}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit / Pass
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleToggleStatus(w)}
                              >
                                {w.status === "active" ? (
                                  <>
                                    <UserX className="h-3.5 w-3.5" />
                                    Pause
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="h-3.5 w-3.5" />
                                    Activate
                                  </>
                                )}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleDeleteWorker(w)}
                                className="text-red-600 border-red-200 hover:bg-red-50"
                                aria-label={`Remove ${w.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : activeTab === "tasks" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={taskFilterWorker}
                onChange={(e) => setTaskFilterWorker(e.target.value)}
                className="rounded-none border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                aria-label="Filter tasks by worker"
              >
                <option value="all">All Workers</option>
                {workers.map((w) => (
                  <option key={w.id} value={w.email}>
                    {w.name} ({w.email})
                  </option>
                ))}
              </select>
              <select
                value={taskFilterStatus}
                onChange={(e) => setTaskFilterStatus(e.target.value)}
                className="rounded-none border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                aria-label="Filter tasks by status"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            {canManage && workers.length > 0 && (
              <Button size="sm" onClick={() => openTaskModal()}>
                <Plus className="h-4 w-4" />
                Assign New Task
              </Button>
            )}
          </div>

          {filteredTasks.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="h-6 w-6" />}
              title="No Tasks Matching Filters"
              description="Assign booth verification, slip distribution, or outreach tasks to your team."
              action={
                canManage && workers.length > 0 ? (
                  <Button onClick={() => openTaskModal()}>
                    <Plus className="h-4 w-4" />
                    Assign First Task
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {filteredTasks.map((task) => {
                const completedCount = task.completedCount ?? 0;
                const pct =
                  task.targetCount && task.targetCount > 0
                    ? Math.min(
                        100,
                        Math.round(
                          (completedCount / task.targetCount) * 100
                        )
                      )
                    : null;
                return (
                  <Card key={task.id} className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-slate-900 dark:text-white">
                          {task.title}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Assigned to{" "}
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {task.assignedWorkerName}
                          </span>{" "}
                          ({task.assignedWorkerEmail})
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          tone={
                            task.priority === "urgent"
                              ? "danger"
                              : task.priority === "high"
                                ? "amber"
                                : "neutral"
                          }
                        >
                          {task.priority}
                        </Badge>
                        <Badge
                          tone={
                            task.status === "completed"
                              ? "success"
                              : task.status === "in_progress"
                                ? "brand"
                                : "neutral"
                          }
                        >
                          {task.status.replace("_", " ")}
                        </Badge>
                      </div>
                    </div>

                    {task.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {task.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <Badge tone="neutral">
                        {TASK_TYPE_LABELS[task.taskType] ?? task.taskType}
                      </Badge>
                      {task.assignedBoothNumber && (
                        <span>Booth: {task.assignedBoothNumber}</span>
                      )}
                      {task.dueDate && <span>Due: {task.dueDate}</span>}
                      {pct !== null && (
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {completedCount}/{task.targetCount} ({pct}%)
                        </span>
                      )}
                    </div>

                    {task.workerNotes && (
                      <div className="rounded-none border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs text-indigo-950 dark:border-indigo-900 dark:bg-indigo-950/30 dark:text-indigo-200">
                        <strong>Worker Note:</strong> {task.workerNotes}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleToggleTaskStatus(task)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {task.status === "completed"
                          ? "Reopen Task"
                          : "Mark Completed"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleDeleteTask(task)}
                        className="text-red-600 border-red-200 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : auditLogs.length === 0 ? (
        <EmptyState
          icon={<Activity className="h-6 w-6" />}
          title="No Team Activity Recorded Yet"
          description="Worker logins, voter edits, contact entries, and task updates appear here in real time."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    {log.summary}
                  </p>
                  <p className="text-xs text-slate-500">
                    {log.actorEmail} ({log.actorRole.replace("_", " ")}) ·{" "}
                    <span className="font-mono">{log.action}</span>
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400">
                  {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </Card>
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
                {editing ? "Edit Team Member" : "Add Team Member"}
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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Work Email *
                  </label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editing)}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    Phone
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    RBAC Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => {
                      const nextRole = e.target.value as
                        | "client_manager"
                        | "field_worker";
                      setRole(nextRole);
                      if (!editing) {
                        setSelectedPermissions(
                          nextRole === "client_manager"
                            ? ALL_WORKER_PERMISSIONS
                            : DEFAULT_FIELD_WORKER_PERMISSIONS
                        );
                      }
                    }}
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="field_worker">Field Worker</option>
                    <option value="client_manager">Client Manager</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Assigned Area / Ward *
                </label>
                <input
                  type="text"
                  required
                  value={assignedArea}
                  onChange={(e) => setAssignedArea(e.target.value)}
                  placeholder="Ward 12 - North Zone"
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Assigned Booth Numbers (comma-separated)
                </label>
                <input
                  type="text"
                  value={boothsCsv}
                  onChange={(e) => setBoothsCsv(e.target.value)}
                  placeholder="101, 102, 105"
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              {/* Granular Dashboard & Feature Permissions Selector */}
              <div className="rounded-none border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Allowed Dashboard Features &amp; Permissions (
                      {selectedPermissions.length}/
                      {WORKER_PERMISSION_DEFINITIONS.length})
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Only ticked modules appear on this worker&apos;s dashboard
                      and navigation.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedPermissions(ALL_WORKER_PERMISSIONS)
                      }
                      className="rounded-none bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50"
                    >
                      Tick All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPermissions([])}
                      className="rounded-none bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                    >
                      Clear All
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {WORKER_PERMISSION_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setSelectedPermissions(preset.permissions)}
                      className="rounded-full bg-white border border-indigo-200 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      Preset: {preset.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-52 overflow-y-auto pr-1">
                  {WORKER_PERMISSION_DEFINITIONS.map((perm) => {
                    const checked = selectedPermissions.includes(perm.key);
                    return (
                      <label
                        key={perm.key}
                        className={`flex items-start gap-2 rounded-none border p-2 cursor-pointer text-xs transition ${
                          checked
                            ? "border-indigo-300 bg-white shadow-2xs"
                            : "border-slate-200 bg-slate-50/70 opacity-80"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePermissionKey(perm.key)}
                          className="mt-0.5 rounded border-slate-300 text-indigo-600"
                        />
                        <span className="leading-tight">
                          <span className="block font-semibold text-slate-900">
                            {perm.label}
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            {perm.description}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {!editing ? (
                <div className="rounded-none border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createLogin}
                      onChange={(e) => setCreateLogin(e.target.checked)}
                    />
                    <KeyRound className="h-3.5 w-3.5 text-[#5865F2]" />
                    Create Sign-In Email &amp; Password for Worker
                  </label>
                  {createLogin && (
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={8}
                          value={tempPassword}
                          onChange={(e) => setTempPassword(e.target.value)}
                          placeholder="Worker password (min 8 chars)"
                          className="w-full control-radius border border-slate-200 bg-white px-3 py-2 pr-9 text-sm font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setTempPassword(generateWorkerPassword());
                          setShowPassword(true);
                        }}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Generate
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-none border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <KeyRound className="h-3.5 w-3.5 text-[#5865F2]" />
                    Reset / Issue New Login Password (optional)
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showPassword ? "text" : "password"}
                        minLength={8}
                        value={tempPassword}
                        onChange={(e) => setTempPassword(e.target.value)}
                        placeholder="Leave blank to keep existing password"
                        className="w-full control-radius border border-slate-200 bg-white px-3 py-2 pr-9 text-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                        aria-label={showPassword ? "Hide password" : "Show password"}
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setTempPassword(generateWorkerPassword());
                        setShowPassword(true);
                      }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Generate
                    </Button>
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
                <Button type="submit">Save Team Member</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {taskModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
            onClick={() => setTaskModalOpen(false)}
          />
          <Card className="relative z-10 w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Assign Task to Worker
              </h2>
              <button
                type="button"
                onClick={() => setTaskModalOpen(false)}
                className="rounded-none p-1 text-slate-400 hover:bg-slate-100"
                aria-label="Close task modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTask} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Assign To Team Member *
                </label>
                <select
                  required
                  value={taskWorkerEmail}
                  onChange={(e) => setTaskWorkerEmail(e.target.value)}
                  className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  {workers.map((w) => (
                    <option key={w.id} value={w.email}>
                      {w.name} ({w.email})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Task Title *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={140}
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g. Distribute voter slips in Booth 101"
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Task Category
                  </label>
                  <select
                    value={taskType}
                    onChange={(e) =>
                      setTaskType(e.target.value as WorkerTaskType)
                    }
                    className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                  >
                    {Object.entries(TASK_TYPE_LABELS).map(([k, label]) => (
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
                    value={taskPriority}
                    onChange={(e) =>
                      setTaskPriority(e.target.value as WorkerTaskPriority)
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Booth No.
                  </label>
                  <input
                    type="text"
                    value={taskBoothNo}
                    onChange={(e) => setTaskBoothNo(e.target.value)}
                    placeholder="101"
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Target Count
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50000}
                    value={taskTargetCount}
                    onChange={(e) => setTaskTargetCount(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    Due Date
                  </label>
                  <input
                    type="date"
                    value={taskDueDate}
                    onChange={(e) => setTaskDueDate(e.target.value)}
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700">
                  Instructions for Worker
                </label>
                <textarea
                  rows={3}
                  value={taskDescription}
                  onChange={(e) => setTaskDescription(e.target.value)}
                  placeholder="Share clear field instructions, landmarks, or outreach notes..."
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTaskModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={savingTask}>
                  {savingTask ? "Assigning..." : "Assign Task"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function WorkerManagement() {
  return (
    <TenantGate allowedRoles={["client_admin", "client_manager"]}>
      {(session) => <WorkerManagementInner session={session} />}
    </TenantGate>
  );
}
