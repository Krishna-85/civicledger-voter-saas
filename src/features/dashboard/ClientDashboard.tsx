"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Activity,
  AlertTriangle,
  BookOpenCheck,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Contact,
  Database,
  ExternalLink,
  FileSpreadsheet,
  HardDrive,
  ListChecks,
  MapPin,
  Megaphone,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import type {
  SessionPayload,
  SystemSettingsRecord,
  WorkerTaskRecord,
} from "@/domain/types";
import {
  canImportExport,
  canManageWorkers,
  hasWorkerPermission,
} from "@/lib/auth/rbac";
import {
  contactRepository,
  reportRepository,
  settingsRepository,
  subscriptionRepository,
  taskRepository,
  voterRepository,
  type ClientDashboardSnapshot,
} from "@/repositories";
import { formatTabularNumber } from "@/lib/utils";
import {
  Badge,
  Button,
  Card,
  ShimmerProgress,
  Skeleton,
} from "@/components/ui/primitives";
import { TenantGate } from "@/components/layout/TenantGate";
import { DualLineTrendChart } from "@/features/dashboard/DualLineTrendChart";

function ClientDashboardInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const tOutreach = useTranslations("outreach");
  const [snapshot, setSnapshot] = useState<ClientDashboardSnapshot | null>(
    null
  );
  const [tasks, setTasks] = useState<WorkerTaskRecord[]>([]);
  const [outreachStats, setOutreachStats] = useState({
    total: 0,
    reached: 0,
    slipsDelivered: 0,
    assistanceNeeded: 0,
    contactsCount: 0,
  });
  const [period, setPeriod] = useState<7 | 30 | 90>(30);
  const [storageMb, setStorageMb] = useState<string>("—");
  const [daysLeft, setDaysLeft] = useState<number | null>(null);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      reportRepository.getClientDashboardSnapshot(session.tenantId, period),
      subscriptionRepository
        .getByTenantId(session.tenantId)
        .catch(() => null),
      settingsRepository.getSystemSettings().catch(() => null),
      voterRepository.listAllByTenant(session.tenantId).catch(() => []),
      contactRepository.listByTenant(session.tenantId).catch(() => []),
      taskRepository
        .listByTenant(
          session.tenantId,
          session.role === "field_worker" ? session.email : undefined
        )
        .catch(() => []),
    ])
      .then(([data, sub, sys, allVoters, allContacts, taskList]) => {
        if (!active) return;
        setSnapshot(data);
        setLoadError(null);
        setTasks(taskList);
        setOutreachStats({
          total: allVoters.length,
          reached: allVoters.filter(
            (v) => v.outreachStatus && v.outreachStatus !== "pending"
          ).length,
          slipsDelivered: allVoters.filter(
            (v) => v.outreachStatus === "slip_delivered"
          ).length,
          assistanceNeeded: allVoters.filter(
            (v) => v.outreachStatus === "assistance_needed"
          ).length,
          contactsCount: allContacts.length,
        });
        if (sys) {
          setMaintenanceMode((sys as SystemSettingsRecord).maintenanceMode);
        }
        const subTyped = sub as { expiresAt: string } | null;
        if (subTyped?.expiresAt) {
          const diff = Math.ceil(
            (new Date(subTyped.expiresAt).getTime() - Date.now()) /
              (1000 * 60 * 60 * 24)
          );
          setDaysLeft(diff);
        }
        if (
          typeof navigator !== "undefined" &&
          navigator.storage &&
          navigator.storage.estimate
        ) {
          return navigator.storage.estimate().catch(() => null);
        }
        return null;
      })
      .then((est) => {
        if (active && est?.usage !== undefined) {
          setStorageMb((est.usage / (1024 * 1024)).toFixed(2));
        }
        if (active) setLoading(false);
      })
      .catch((err) => {
        if (active) {
          setLoadError(
            err instanceof Error
              ? err.message
              : "Could not load workspace dashboard."
          );
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [session.tenantId, session.role, session.email, period, reloadNonce]);

  async function handleQuickTaskStatus(
    task: WorkerTaskRecord,
    status: "in_progress" | "completed"
  ) {
    try {
      await taskRepository.updateWorkerProgress(
        session.tenantId,
        task.id,
        { status },
        session.email
      );
      setReloadNonce((n) => n + 1);
    } catch {
      // handled cleanly via reload/tasks page
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-40 rounded-none" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Skeleton className="h-96 rounded-none lg:col-span-8" />
          <Skeleton className="h-96 rounded-none lg:col-span-4" />
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="mx-auto max-w-3xl py-12">
        <Card className="p-8 text-center space-y-4">
          <AlertTriangle className="h-8 w-8 text-amber-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">
            Dashboard Temporarily Unavailable
          </h2>
          <p className="text-xs text-slate-600">
            {loadError ||
              "Could not connect to workspace metrics. Please retry."}
          </p>
          <Button
            onClick={() => {
              setLoading(true);
              setReloadNonce((n) => n + 1);
            }}
          >
            <RefreshCw className="h-4 w-4" />
            Retry Dashboard
          </Button>
        </Card>
      </div>
    );
  }

  const { summary } = snapshot;
  const allowImport = canImportExport(session.role);
  const isManager = canManageWorkers(session.role);
  const openTasks = tasks.filter((t) => t.status !== "completed");
  const completedTasksCount = tasks.filter(
    (t) => t.status === "completed"
  ).length;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {maintenanceMode && (
        <div className="rounded-none border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          Platform Maintenance Notice: Scheduled maintenance notice is active. Your offline local database continues operating normally.
        </div>
      )}

      {daysLeft !== null && daysLeft <= 30 && (
        <div className="rounded-none border border-[#5865F2]/25 bg-[#5865F2]/8 px-4 py-3 text-xs font-medium text-slate-800 flex items-center justify-between gap-2">
          <span>
            Subscription Notice: <strong>{Math.max(0, daysLeft)} day(s)</strong> remaining before renewal. Contact your platform administrator to renew via cash receipt.
          </span>
          <Badge tone={daysLeft <= 7 ? "amber" : "brand"}>
            {Math.max(0, daysLeft)}d left
          </Badge>
        </div>
      )}

      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {session.tenantName ?? "Workspace"} Dashboard
          </h1>
          <p className="text-sm text-slate-600">
            Real-time metrics computed from local IndexedDB tenant records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasWorkerPermission(session, "view_voters") && (
            <Link
              href="/app/voters"
              className="inline-flex h-9 items-center gap-1.5 control-radius bg-[#5865F2] px-3 text-xs font-medium text-white hover:bg-[#4752c4]"
            >
              <Plus className="h-3.5 w-3.5" />
              Voters
            </Link>
          )}
          {hasWorkerPermission(session, "view_contacts") && (
            <Link
              href="/app/contacts"
              className="inline-flex h-9 items-center gap-1.5 control-radius border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Contact className="h-3.5 w-3.5 text-[#5865F2]" />
              Contacts ({formatTabularNumber(outreachStats.contactsCount)})
            </Link>
          )}
          {hasWorkerPermission(session, "view_lists") && (
            <Link
              href="/app/lists"
              className="inline-flex h-9 items-center gap-1.5 control-radius border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ListChecks className="h-3.5 w-3.5 text-emerald-600" />
              Lists &amp; Export
            </Link>
          )}
          {hasWorkerPermission(session, "view_voters") && (
            <Link
              href="/app/search"
              className="inline-flex h-9 items-center gap-1.5 control-radius border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Search className="h-3.5 w-3.5" />
              Search
            </Link>
          )}
          {allowImport && (
            <Link
              href="/app/import-export"
              className="inline-flex h-9 items-center gap-1.5 control-radius border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Import / Print
            </Link>
          )}
          <Badge tone="success">
            Subscription: {session.subscriptionStatus ?? "active"}
          </Badge>
          <Badge tone="brand">
            Pending Sync: {formatTabularNumber(summary.pendingSyncCount)}
          </Badge>
        </div>
      </div>

      {/* Field Worker Action Portal vs Client Admin Oversight Banner */}
      {!isManager ? (
        <div className="space-y-4">
          <Card className="border-indigo-500/20 bg-gradient-to-br from-indigo-50/70 via-white to-slate-50/70 p-6 dark:from-indigo-950/20 dark:via-slate-900 dark:to-slate-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-none bg-indigo-600 text-white shadow-sm">
                  <ClipboardList className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-white">
                      My Assigned Field Tasks
                    </h2>
                    <Badge tone={openTasks.length > 0 ? "amber" : "success"}>
                      {openTasks.length} Open · {completedTasksCount} Done
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                    Assigned by your team admin for <span className="font-medium">{session.email}</span>. Update progress right here or open the full Task Portal.
                  </p>
                </div>
              </div>
              <Link href="/app/tasks">
                <Button size="sm" variant="secondary">
                  <ListChecks className="h-4 w-4" />
                  Open All Tasks
                </Button>
              </Link>
            </div>

            {openTasks.length === 0 ? (
              <div className="mt-4 rounded-none border border-dashed border-slate-200 bg-white/70 p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                No pending tasks assigned right now. You can browse shared contacts, voters, or booth lists below.
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
                {openTasks.slice(0, 4).map((task) => {
                  const completedCount = task.completedCount ?? 0;
                  const progressPct =
                    task.targetCount && task.targetCount > 0
                      ? Math.min(100, Math.round((completedCount / task.targetCount) * 100))
                      : null;
                  return (
                    <div
                      key={task.id}
                      className="flex flex-col justify-between gap-3 rounded-none border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-950/70"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {task.title}
                          </span>
                          <div className="flex items-center gap-1.5">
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
                            <Badge tone={task.status === "in_progress" ? "brand" : "neutral"}>
                              {task.status === "in_progress" ? "In Progress" : "Pending"}
                            </Badge>
                          </div>
                        </div>
                        {task.description && (
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {task.description}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          {task.assignedBoothNumber && (
                            <span className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-400">
                              <MapPin className="h-3 w-3" />
                              Booth {task.assignedBoothNumber}
                            </span>
                          )}
                          {task.dueDate && <span>Due: {task.dueDate}</span>}
                          {progressPct !== null && (
                            <span className="font-mono">
                              Progress: {completedCount}/{task.targetCount} ({progressPct}%)
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {task.status === "pending" && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleQuickTaskStatus(task, "in_progress")}
                          >
                            <Play className="h-3.5 w-3.5" />
                            Start Task
                          </Button>
                        )}
                        <Button
                          size="sm"
                          onClick={() => void handleQuickTaskStatus(task, "completed")}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Mark Completed
                        </Button>
                        {task.assignedBoothNumber && (
                          <Link href={`/app/voters?booth=${encodeURIComponent(task.assignedBoothNumber)}`}>
                            <Button size="sm" variant="ghost">
                              <ExternalLink className="h-3.5 w-3.5" />
                              Booth Voters
                            </Button>
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {hasWorkerPermission(session, "panna_doorstep") && (
              <Link
                href="/app/panna"
                className="group rounded-none border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Door-to-Door
                  </span>
                  <BookOpenCheck className="h-4 w-4 text-indigo-600" />
                </div>
                <p className="mt-1.5 font-heading text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white">
                  Panna &amp; Family
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  1-tap household &amp; batch walk
                </p>
              </Link>
            )}

            {hasWorkerPermission(session, "polling_war_room") && (
              <Link
                href="/app/poll-day"
                className="group rounded-none border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Live Turnout
                  </span>
                  <Radio className="h-4 w-4 text-rose-600" />
                </div>
                <p className="mt-1.5 font-heading text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white">
                  Poll-Day War Room
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  1-tap S.No mark &amp; assistance
                </p>
              </Link>
            )}

            {hasWorkerPermission(session, "grievances") && (
              <Link
                href="/app/grievances"
                className="group rounded-none border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Civic Issues
                  </span>
                  <Megaphone className="h-4 w-4 text-amber-600" />
                </div>
                <p className="mt-1.5 font-heading text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white">
                  Jan Samasya Desk
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Log &amp; update ward issues
                </p>
              </Link>
            )}

            {hasWorkerPermission(session, "view_contacts") && (
              <Link
                href="/app/contacts"
                className="group rounded-none border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Shared Directory
                  </span>
                  <Contact className="h-4 w-4 text-indigo-600" />
                </div>
                <p className="mt-1.5 font-heading text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white">
                  People &amp; Contacts
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatTabularNumber(outreachStats.total)} workspace contacts
                </p>
              </Link>
            )}

            {hasWorkerPermission(session, "view_voters") && (
              <Link
                href="/app/voters"
                className="group rounded-none border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Shared Rolls
                  </span>
                  <Database className="h-4 w-4 text-emerald-600" />
                </div>
                <p className="mt-1.5 font-heading text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white">
                  Voter Database
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {formatTabularNumber(summary.totalVoters)} shared records
                </p>
              </Link>
            )}

            {hasWorkerPermission(session, "view_lists") && (
              <Link
                href="/app/lists"
                className="group rounded-none border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Lists &amp; Slips
                  </span>
                  <FileSpreadsheet className="h-4 w-4 text-amber-600" />
                </div>
                <p className="mt-1.5 font-heading text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white">
                  Voter Lists &amp; PDF
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Export slips &amp; PNG cards
                </p>
              </Link>
            )}

            {hasWorkerPermission(session, "field_surveys") && (
              <Link
                href="/app/surveys"
                className="group rounded-none border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Ground Intake
                  </span>
                  <ClipboardCheck className="h-4 w-4 text-sky-600" />
                </div>
                <p className="mt-1.5 font-heading text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white">
                  Civic Surveys
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Collect ward feedback
                </p>
              </Link>
            )}

            {hasWorkerPermission(session, "roll_audit") && (
              <Link
                href="/app/roll-audit"
                className="group rounded-none border border-slate-200 bg-white p-4 transition hover:border-indigo-300 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Roll Quality
                  </span>
                  <ShieldAlert className="h-4 w-4 text-violet-600" />
                </div>
                <p className="mt-1.5 font-heading text-base font-bold text-slate-900 group-hover:text-indigo-600 dark:text-white">
                  Roll Audit &amp; Cleanup
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Duplicate EPIC &amp; gaps
                </p>
              </Link>
            )}
          </div>
        </div>
      ) : (
        <Card className="flex flex-col gap-3 border-slate-200 bg-gradient-to-r from-slate-50 via-white to-indigo-50/40 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/20">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-none bg-indigo-600 text-white shadow-sm">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-heading text-base font-bold text-slate-900 dark:text-white">
                  Worker Oversight &amp; Task Control
                </h2>
                <Badge tone="brand">{openTasks.length} Active Tasks</Badge>
                <Badge tone="success">{completedTasksCount} Completed</Badge>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Create worker email/password logins, assign booth tasks, and monitor live progress &amp; activity logs.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/app/tasks">
              <Button size="sm" variant="secondary">
                <ListChecks className="h-4 w-4" />
                Task Board
              </Button>
            </Link>
            <Link href="/app/workers">
              <Button size="sm">
                <Users className="h-4 w-4" />
                Manage Team &amp; Logins
              </Button>
            </Link>
          </div>
        </Card>
      )}

      {/* Top 3-Column KPI Grid (Design Reference: p-7, 48x48 icon, 30px mono heading, badge) */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Card staggerIndex={0} className="p-7">
          <div className="flex items-start justify-between">
            <div className="flex h-12 w-12 items-center justify-center rounded-none bg-blue-50 text-[#5865F2]">
              <Database className="h-6 w-6" />
            </div>
            <Badge tone="brand">
              {formatTabularNumber(summary.totalVillages)} villages
            </Badge>
          </div>
          <p className="mt-5 text-xs font-medium uppercase tracking-wider text-slate-500">
            Total Voters
          </p>
          <p className="mt-1 tabular-nums-mono text-[30px] font-bold tracking-tight text-slate-900 animate-counter-pop">
            {formatTabularNumber(summary.totalVoters)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Across {formatTabularNumber(summary.totalBooths)} polling booths
          </p>
        </Card>

        <Card staggerIndex={1} className="p-7">
          <div className="flex items-start justify-between">
            <div className="flex h-12 w-12 items-center justify-center rounded-none bg-emerald-50 text-[#10B981]">
              <Building2 className="h-6 w-6" />
            </div>
            <Badge tone="success">
              {formatTabularNumber(summary.totalWorkers)} workers
            </Badge>
          </div>
          <p className="mt-5 text-xs font-medium uppercase tracking-wider text-slate-500">
            Booths &amp; Field Team
          </p>
          <p className="mt-1 tabular-nums-mono text-[30px] font-bold tracking-tight text-slate-900 animate-counter-pop">
            {formatTabularNumber(summary.totalBooths)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {formatTabularNumber(summary.totalWorkers)} registered field workers
          </p>
        </Card>

        <Card staggerIndex={2} className="p-7">
          <div className="flex items-start justify-between">
            <div className="flex h-12 w-12 items-center justify-center rounded-none bg-amber-50 text-amber-600">
              <ClipboardList className="h-6 w-6" />
            </div>
            <Badge tone="amber">
              {formatTabularNumber(summary.totalSurveys)} active surveys
            </Badge>
          </div>
          <p className="mt-5 text-xs font-medium uppercase tracking-wider text-slate-500">
            Survey Responses
          </p>
          <p className="mt-1 tabular-nums-mono text-[30px] font-bold tracking-tight text-slate-900 animate-counter-pop">
            {formatTabularNumber(summary.totalSurveyResponses)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Avg completeness: {summary.averageCompleteness}%
          </p>
        </Card>
      </div>

      {/* 12-Column Analytics & Booth Rankings Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <DualLineTrendChart
            data={snapshot.trendSeries}
            period={period}
            onPeriodChange={setPeriod}
          />
        </div>

        <Card className="p-7 lg:col-span-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold tracking-tight text-slate-900">
                Booth-Wise Statistics
              </h2>
              <MapPin className="h-4 w-4 text-[#5865F2]" />
            </div>
            <p className="text-xs text-slate-500">
              Top booths by stored voter count
            </p>

            {snapshot.boothStats.length === 0 ? (
              <p className="mt-8 text-center text-xs text-slate-500">
                No booth data yet. Booth counts compute automatically from
                stored voter and booth records.
              </p>
            ) : (
              <div className="mt-5 space-y-3.5">
                {snapshot.boothStats.slice(0, 6).map((b) => (
                  <Link
                    key={b.boothNumber}
                    href={`/app/voters?booth=${encodeURIComponent(b.boothNumber)}`}
                    className="block space-y-1 rounded-none p-1 -mx-1 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 truncate">
                        Booth {b.boothNumber} · {b.boothName}
                      </span>
                      <span className="tabular-nums-mono font-bold text-slate-900">
                        {formatTabularNumber(b.voterCount)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-none bg-slate-100">
                      <div
                        className="h-full rounded-none bg-[#5865F2]"
                        style={{ width: `${Math.max(4, b.sharePercent)}%` }}
                      />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 border-t border-slate-100 pt-4 space-y-3">
            <ShimmerProgress
              value={summary.averageCompleteness}
              label="Data Completeness Score"
            />
            <ShimmerProgress
              value={
                outreachStats.total > 0
                  ? Math.round(
                      (outreachStats.reached / outreachStats.total) * 100
                    )
                  : 0
              }
              label={`Field Outreach (${formatTabularNumber(outreachStats.slipsDelivered)} ${tOutreach("slip_delivered")})`}
            />
            <div className="flex flex-wrap gap-2 text-center text-[11px]">
              <div className="flex-1 min-w-[78px] rounded-none bg-emerald-50 px-2 py-1.5 text-emerald-700 font-semibold tabular-nums-mono">
                ≥80%: {snapshot.completenessBuckets.high}
              </div>
              <div className="flex-1 min-w-[78px] rounded-none bg-amber-50 px-2 py-1.5 text-amber-700 font-semibold tabular-nums-mono">
                Assist: {outreachStats.assistanceNeeded}
              </div>
              <div className="flex-1 min-w-[78px] rounded-none bg-slate-100 px-2 py-1.5 text-slate-700 font-semibold tabular-nums-mono">
                &lt;50%: {snapshot.completenessBuckets.low}
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* 3-Card Insights Row (Emerald-50, Amber-50, Indigo-50) */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {snapshot.insights.map((insight, idx) => {
          const tint =
            insight.category === "growth"
              ? "bg-emerald-50/80 border-emerald-200"
              : insight.category === "alert"
                ? "bg-amber-50/80 border-amber-200"
                : "bg-indigo-50/80 border-indigo-200";
          return (
            <Card key={insight.id} staggerIndex={idx} className={`p-6 ${tint}`}>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                  <Sparkles className="h-3.5 w-3.5 text-[#5865F2]" />
                  {insight.category}
                </span>
                <span className="tabular-nums-mono text-xs font-semibold text-slate-800">
                  {insight.metricLabel}
                </span>
              </div>
              <h3 className="mt-3 text-base font-bold text-slate-900">
                {insight.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                {insight.description}
              </p>
            </Card>
          );
        })}
      </div>

      {/* Bottom Operational Row: Recent Voters, Recent Activities, Import History & Offline Status */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Users className="h-4 w-4 text-[#5865F2]" />
              Recently Added Voters
            </h2>
            <Link
              href="/app/voters"
              className="text-xs font-semibold text-[#5865F2] hover:underline"
            >
              Open Table
            </Link>
          </div>
          {snapshot.recentVoters.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              No voter records added yet.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100 text-xs">
              {snapshot.recentVoters.map((v) => (
                <li key={v.id} className="py-2 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900">{v.voterName}</p>
                    <p className="text-slate-500">
                      Booth {v.boothNumber} · {v.village}
                    </p>
                  </div>
                  <span className="tabular-nums-mono text-[11px] text-slate-500">
                    {v.epicId || "No EPIC"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-6">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#10B981]" />
            Recent Tenant Activities
          </h2>
          {snapshot.recentActivities.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">
              No tenant activity logged yet.
            </p>
          ) : (
            <ul className="mt-4 space-y-2.5 text-xs">
              {snapshot.recentActivities.map((act) => (
                <li
                  key={act.id}
                  className="rounded-none border border-slate-100 bg-slate-50/70 px-3 py-2"
                >
                  <p className="font-semibold text-slate-800">{act.summary}</p>
                  <p className="mt-0.5 tabular-nums-mono text-[11px] text-slate-500">
                    {act.action} ·{" "}
                    {new Date(act.createdAt).toLocaleString("en-IN")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-6 space-y-5">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#5865F2]" />
              Import History
            </h2>
            {snapshot.importHistory.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                No CSV/XLSX imports recorded yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-2 text-xs">
                {snapshot.importHistory.map((imp) => (
                  <li
                    key={imp.id}
                    className="flex items-center justify-between rounded-none border border-slate-100 px-3 py-2"
                  >
                    <span className="font-medium text-slate-800 truncate">
                      {imp.fileName}
                    </span>
                    <span className="tabular-nums-mono text-slate-600">
                      +{imp.importedCount}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-slate-100 pt-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-[#10B981]" />
              Offline Storage Status
            </h3>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-none bg-slate-50 p-2.5 border border-slate-200">
                <dt className="text-slate-500">IndexedDB Used</dt>
                <dd className="mt-0.5 tabular-nums-mono font-bold text-slate-900">
                  {storageMb} MB
                </dd>
              </div>
              <div className="rounded-none bg-slate-50 p-2.5 border border-slate-200">
                <dt className="text-slate-500">Cloud Sync</dt>
                <dd className="mt-0.5 font-semibold text-amber-700">
                  Local-First Queue
                </dd>
              </div>
            </dl>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function ClientDashboard() {
  return (
    <TenantGate>
      {(session) => <ClientDashboardInner session={session} />}
    </TenantGate>
  );
}
