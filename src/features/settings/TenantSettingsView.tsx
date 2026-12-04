"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Download,
  HardDrive,
  KeyRound,
  RefreshCw,
  Save,
  Settings,
  Upload,
} from "lucide-react";
import type {
  AuditLogRecord,
  LocaleCode,
  SessionPayload,
  SyncQueueItem,
  TenantSettingsRecord,
} from "@/domain/types";
import { canBackupRestore, canEditTenantSettings } from "@/lib/auth/rbac";
import {
  exportTenantBackupBundle,
  restoreTenantBackupBundle,
} from "@/lib/backup/tenant-backup";
import { auditRepository } from "@/repositories";
import { authRepository } from "@/repositories";
import { settingsRepository } from "@/repositories";
import { useAppLocale, useToast } from "@/components/providers/AppProviders";
import {
  Badge,
  Button,
  Card,
  Skeleton,
} from "@/components/ui/primitives";
import { TenantGate } from "@/components/layout/TenantGate";

function TenantSettingsInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const { pushToast } = useToast();
  const { setLocale } = useAppLocale();
  const canEdit = canEditTenantSettings(session.role);
  const canBackup = canBackupRestore(session.role);

  const [settings, setSettings] = useState<TenantSettingsRecord | null>(null);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    const [s, q, logs] = await Promise.all([
      settingsRepository.getTenantSettings(session.tenantId),
      settingsRepository.listSyncQueue(session.tenantId),
      auditRepository.listByTenant(session.tenantId, 40),
    ]);
    setSettings(s);
    setSyncQueue(q);
    setAuditLogs(logs);
    setLoading(false);
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    Promise.all([
      settingsRepository.getTenantSettings(session.tenantId),
      settingsRepository.listSyncQueue(session.tenantId),
      auditRepository.listByTenant(session.tenantId, 40),
    ])
      .then(([s, q, logs]) => {
        if (!active) return;
        setSettings(s);
        setSyncQueue(q);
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

  async function handleChangeOwnPassword(e: React.FormEvent) {
    e.preventDefault();
    setChangingPassword(true);
    try {
      await authRepository.changeOwnPassword(
        session.userId,
        currentPassword,
        newPassword
      );
      setCurrentPassword("");
      setNewPassword("");
      pushToast({ title: "Password Updated", variant: "success" });
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Password Change Failed",
        description:
          error instanceof Error ? error.message : "Check current password.",
        variant: "error",
      });
    } finally {
      setChangingPassword(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings || !canEdit) return;
    setSaving(true);
    try {
      const updated = await settingsRepository.updateTenantSettings(
        session.tenantId,
        {
          organizationName: settings.organizationName,
          defaultState: settings.defaultState,
          defaultDistrict: settings.defaultDistrict,
          defaultConstituency: settings.defaultConstituency,
          locale: settings.locale,
          tablePageSize: settings.tablePageSize,
        }
      );
      setLocale(updated.locale);
      await auditRepository.record({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "tenant.settings_updated",
        entityType: "settings",
        entityId: session.tenantId,
        summary: `Updated workspace settings (${updated.organizationName}, locale=${updated.locale})`,
      });
      pushToast({ title: "Workspace Settings Saved", variant: "success" });
    } catch (error) {
      pushToast({
        title: "Save Failed",
        description:
          error instanceof Error ? error.message : "Check form fields.",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleExportBackup() {
    const bundle = await exportTenantBackupBundle(session.tenantId);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `civicledger-backup-${session.tenantId.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ title: "JSON Backup Downloaded", variant: "success" });
  }

  async function handleRestoreBackup(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !canBackup) return;
    try {
      const text = await file.text();
      const rawJson = JSON.parse(text) as unknown;
      const summary = await restoreTenantBackupBundle(
        session.tenantId,
        rawJson
      );
      await auditRepository.record({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "tenant.backup_restored",
        entityType: "backup",
        entityId: file.name,
        summary: `Restored backup (${summary.voters} voters, ${summary.booths} booths)`,
      });
      pushToast({
        title: "Backup Restored",
        description: `Restored ${summary.voters} voters, ${summary.booths} booths, ${summary.lists} lists.`,
        variant: "success",
      });
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Restore Failed",
        description:
          error instanceof Error ? error.message : "Invalid backup JSON file.",
        variant: "error",
      });
    }
  }

  if (loading || !settings) {
    return <Skeleton className="h-96 rounded-none" />;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Workspace Settings, Backup &amp; Sync Queue
        </h1>
        <p className="text-sm text-slate-600">
          Configure tenant defaults, export/restore offline IndexedDB backups,
          and inspect pending sync queue items.
        </p>
      </div>

      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Settings className="h-4 w-4 text-[#5865F2]" />
            Organization &amp; Default Geography
          </h2>
          {!canEdit && <Badge tone="neutral">Read-only ({session.role})</Badge>}
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Organization Name
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.organizationName}
                onChange={(e) =>
                  setSettings({ ...settings, organizationName: e.target.value })
                }
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Default State
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.defaultState}
                onChange={(e) =>
                  setSettings({ ...settings, defaultState: e.target.value })
                }
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Default District
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.defaultDistrict}
                onChange={(e) =>
                  setSettings({ ...settings, defaultDistrict: e.target.value })
                }
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Default Constituency
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={settings.defaultConstituency}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    defaultConstituency: e.target.value,
                  })
                }
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Preferred Language
              </label>
              <select
                disabled={!canEdit}
                value={settings.locale}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    locale: e.target.value as LocaleCode,
                  })
                }
                className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
              >
                <option value="en">English (EN)</option>
                <option value="hi">Hindi (हिन्दी)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Default Table Page Size
              </label>
              <input
                type="number"
                min={10}
                max={200}
                disabled={!canEdit}
                value={settings.tablePageSize}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    tablePageSize: Number(e.target.value) || 25,
                  })
                }
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
          </div>

          {canEdit && (
            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                <Save className="h-4 w-4" />
                {saving ? "Saving..." : "Save Settings"}
              </Button>
            </div>
          )}
        </form>
      </Card>

      <Card className="p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-[#10B981]" />
              Offline IndexedDB Backup &amp; Restore
            </h2>
            <p className="text-xs text-slate-500">
              Export or restore all tenant voters, booths, lists, workers, and
              surveys as a tenant-scoped JSON archive.
            </p>
          </div>
          {canBackup && (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={handleExportBackup}>
                <Download className="h-4 w-4" />
                Export JSON Backup
              </Button>
              <label className="inline-flex h-9 items-center gap-2 control-radius bg-[#5865F2] px-3 text-xs font-medium text-white cursor-pointer hover:bg-[#4752c4]">
                <Upload className="h-4 w-4" />
                Restore JSON
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={handleRestoreBackup}
                  className="hidden"
                />
              </label>
            </div>
          )}
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-[#5865F2]" />
            Offline Sync Queue ({syncQueue.length})
          </h2>
          <Badge tone="amber">
            {process.env.NEXT_PUBLIC_DATA_PROVIDER === "firebase"
              ? "Cloud Sync Active"
              : "Local-First Queue Ready for Phase 12"}
          </Badge>
        </div>

        {syncQueue.length === 0 ? (
          <p className="text-xs text-slate-500">
            No pending sync mutations queued.
          </p>
        ) : (
          <div className="max-h-60 overflow-auto rounded-none border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Entity</th>
                  <th className="px-3 py-2">Operation</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Queued At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {syncQueue.slice(0, 50).map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2 font-medium">
                      {item.entityType} · {item.entityId.slice(0, 8)}
                    </td>
                    <td className="px-3 py-2 uppercase">{item.operation}</td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          item.status === "failed" || item.status === "conflict"
                            ? "danger"
                            : "amber"
                        }
                      >
                        {item.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 tabular-nums-mono text-slate-500">
                      {new Date(item.createdAt).toLocaleString("en-IN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-[#5865F2]" />
          Change Account Password
        </h2>
        <form
          onSubmit={handleChangeOwnPassword}
          className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-600">
              Current Password
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600">
              New Password (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
            />
          </div>
          <Button type="submit" disabled={changingPassword}>
            {changingPassword ? "Updating..." : "Update Password"}
          </Button>
        </form>
      </Card>

      <Card className="p-6 space-y-3">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Activity className="h-4 w-4 text-[#10B981]" />
          Workspace Audit Trail ({auditLogs.length})
        </h2>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No tenant audit events yet.</p>
        ) : (
          <div className="max-h-64 overflow-y-auto space-y-2 text-xs">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-none border border-slate-200 px-3.5 py-2"
              >
                <div>
                  <span className="font-semibold text-[#5865F2]">
                    {log.action}
                  </span>
                  <span className="mx-2 text-slate-300">•</span>
                  <span className="text-slate-800">{log.summary}</span>
                </div>
                <span className="tabular-nums-mono text-[11px] text-slate-500 shrink-0">
                  {log.actorEmail} ·{" "}
                  {new Date(log.createdAt).toLocaleString("en-IN")}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export default function TenantSettingsView() {
  return (
    <TenantGate allowedRoles={["client_admin"]}>
      {(session) => <TenantSettingsInner session={session} />}
    </TenantGate>
  );
}
