"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  IndianRupee,
  Receipt,
  Search,
  Settings,
  UserPlus,
} from "lucide-react";
import { escapeCsvCell } from "@/lib/security/sanitize";
import type {
  AuditLogRecord,
  ManualPaymentRecord,
  SessionPayload,
  SubscriptionRecord,
  SubscriptionStatus,
  SystemSettingsRecord,
  TenantClient,
} from "@/domain/types";
import { auditRepository } from "@/repositories";
import { authRepository } from "@/repositories";
import { clientRepository } from "@/repositories";
import { settingsRepository } from "@/repositories";
import { subscriptionRepository } from "@/repositories";
import { formatTabularNumber } from "@/lib/utils";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Skeleton,
} from "@/components/ui/primitives";
import { useToast } from "@/components/providers/AppProviders";
import { ClientRegistrationModal } from "@/features/admin/ClientRegistrationModal";
import { ClientDetailsDrawer } from "@/features/admin/ClientDetailsDrawer";
import { PaymentReceiptModal } from "@/features/admin/PaymentReceiptModal";

type AdminTab = "clients" | "payments" | "audit" | "settings";

export function SuperAdminConsole() {
  const router = useRouter();
  const { pushToast } = useToast();

  const [session, setSession] = useState<SessionPayload | null>(null);
  const [clients, setClients] = useState<TenantClient[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [payments, setPayments] = useState<ManualPaymentRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [sysSettings, setSysSettings] = useState<SystemSettingsRecord | null>(
    null
  );
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<AdminTab>("clients");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | SubscriptionStatus
  >("all");

  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [receiptTarget, setReceiptTarget] = useState<{
    payment: ManualPaymentRecord;
    client: TenantClient;
  } | null>(null);

  const loadAll = useCallback(async () => {
    const [sess, cl, subs, pays, logs, settings] = await Promise.all([
      authRepository.getCurrentSession(),
      clientRepository.listClients(),
      subscriptionRepository.listAllSubscriptions(),
      subscriptionRepository.listAllPayments(),
      auditRepository.listGlobal(150),
      settingsRepository.getSystemSettings(),
    ]);
    setSession(sess);
    setClients(cl);
    setSubscriptions(subs);
    setPayments(pays);
    setAuditLogs(logs);
    setSysSettings(settings);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    authRepository
      .verifyLiveSession()
      .then(async (live) => {
        if (!active) return;
        if (live.status === "unauthenticated") {
          setLoading(false);
          router.replace("/login");
          return;
        }
        if (live.session.role !== "super_admin") {
          setLoading(false);
          router.replace(
            live.status === "subscription_blocked"
              ? "/subscription-blocked"
              : "/app"
          );
          return;
        }
        setSession(live.session);
        try {
          const [cl, subs, pays, logs, settings] = await Promise.all([
            clientRepository.listClients(),
            subscriptionRepository.listAllSubscriptions(),
            subscriptionRepository.listAllPayments(),
            auditRepository.listGlobal(150),
            settingsRepository.getSystemSettings(),
          ]);
          if (!active) return;
          setClients(cl);
          setSubscriptions(subs);
          setPayments(pays);
          setAuditLogs(logs);
          setSysSettings(settings);
        } catch (err) {
          if (active) {
            pushToast({
              title: "Data Load Warning",
              description:
                err instanceof Error
                  ? err.message
                  : "Failed to load admin records from database.",
              variant: "error",
            });
          }
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router, pushToast]);

  const subscriptionMap = useMemo(() => {
    const map = new Map<string, SubscriptionRecord>();
    for (const s of subscriptions) {
      map.set(s.tenantId, s);
    }
    return map;
  }, [subscriptions]);

  const clientMap = useMemo(() => {
    const map = new Map<string, TenantClient>();
    for (const c of clients) {
      map.set(c.id, c);
    }
    return map;
  }, [clients]);

  const metrics = useMemo(() => {
    const active = clients.filter(
      (c) => c.subscriptionStatus === "active"
    ).length;
    const expired = clients.filter(
      (c) => c.subscriptionStatus === "expired"
    ).length;
    const suspended = clients.filter(
      (c) => c.subscriptionStatus === "suspended"
    ).length;
    const pending = clients.filter(
      (c) => c.subscriptionStatus === "pending_activation"
    ).length;
    const cashTotal = payments.reduce((sum, p) => sum + p.amountInr, 0);
    return {
      total: clients.length,
      active,
      expired,
      suspended,
      pending,
      cashTotal,
    };
  }, [clients, payments]);

  const filteredClients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clients.filter((c) => {
      if (statusFilter !== "all" && c.subscriptionStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        c.organizationName.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
      );
    });
  }, [clients, searchQuery, statusFilter]);

  const [nowMs] = useState(() => Date.now());

  const expiringSoonClients = useMemo(() => {
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    return clients.filter((c) => {
      if (c.subscriptionStatus !== "active") return false;
      const sub = subscriptionMap.get(c.id);
      if (!sub) return false;
      const diff = new Date(sub.expiresAt).getTime() - nowMs;
      return diff > 0 && diff <= thirtyDaysMs;
    });
  }, [clients, subscriptionMap, nowMs]);

  function exportAuditLogsCsv() {
    const headers = ["Timestamp", "Action", "Summary", "Actor", "Role", "Tenant"];
    const lines = [
      headers.map(escapeCsvCell).join(","),
      ...auditLogs.map((l) =>
        [
          l.createdAt,
          l.action,
          l.summary,
          l.actorEmail,
          l.actorRole,
          l.tenantId ?? "global",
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
    a.download = `civicledger-global-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const selectedClient = selectedClientId
    ? clientMap.get(selectedClientId) ?? null
    : null;
  const selectedSubscription = selectedClient
    ? subscriptionMap.get(selectedClient.id) ?? null
    : null;

  async function handleSaveSystemSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!sysSettings || !session) return;
    const updated = await settingsRepository.updateSystemSettings({
      platformName: sysSettings.platformName,
      defaultTrialDays: sysSettings.defaultTrialDays,
      maintenanceMode: sysSettings.maintenanceMode,
    });
    await auditRepository.record({
      tenantId: null,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "system.settings_updated",
      entityType: "system_settings",
      entityId: "global",
      summary: `Updated platform settings (${updated.platformName})`,
    });
    pushToast({ title: "System Settings Saved", variant: "success" });
    await loadAll();
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-none" />
          ))}
        </div>
        <Skeleton className="h-80 rounded-none" />
      </div>
    );
  }

  if (!session || session.role !== "super_admin") {
    return (
      <EmptyState
        icon={<Ban className="h-6 w-6 text-red-600" />}
        title="Super Admin Authorization Required"
        description="Sign in with a verified Super Admin account to manage client tenants, manual cash subscriptions, and global audit logs."
      />
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Super Admin Control Center
          </h1>
          <p className="text-sm text-slate-600">
            Multi-tenant provisioning, manual cash subscriptions, and audit
            governance.
          </p>
        </div>
        <Button onClick={() => setRegisterModalOpen(true)}>
          <UserPlus className="h-4 w-4" />
          Register Client
        </Button>
      </div>

      {/* Expiring Soon Alert */}
      {expiringSoonClients.length > 0 && (
        <div className="rounded-none border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            {expiringSoonClients.length} active client subscription(s) expiring within 30 days:{" "}
            <strong>
              {expiringSoonClients.map((c) => c.organizationName).join(", ")}
            </strong>
          </span>
          <Badge tone="amber">Renewal Alert</Badge>
        </div>
      )}

      {/* Global KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card staggerIndex={0} className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Total Clients
            </span>
            <Building2 className="h-4 w-4 text-[#5865F2]" />
          </div>
          <p className="mt-2 tabular-nums-mono text-2xl font-bold text-slate-900 animate-counter-pop">
            {formatTabularNumber(metrics.total)}
          </p>
        </Card>

        <Card staggerIndex={1} className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Active</span>
            <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
          </div>
          <p className="mt-2 tabular-nums-mono text-2xl font-bold text-[#10B981] animate-counter-pop">
            {formatTabularNumber(metrics.active)}
          </p>
        </Card>

        <Card staggerIndex={2} className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Expired / Pending
            </span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2 tabular-nums-mono text-2xl font-bold text-amber-600 animate-counter-pop">
            {formatTabularNumber(metrics.expired + metrics.pending)}
          </p>
        </Card>

        <Card staggerIndex={3} className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Suspended
            </span>
            <Ban className="h-4 w-4 text-red-500" />
          </div>
          <p className="mt-2 tabular-nums-mono text-2xl font-bold text-red-600 animate-counter-pop">
            {formatTabularNumber(metrics.suspended)}
          </p>
        </Card>

        <Card staggerIndex={4} className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Cash Collected
            </span>
            <IndianRupee className="h-4 w-4 text-[#5865F2]" />
          </div>
          <p className="mt-2 tabular-nums-mono text-2xl font-bold text-slate-900 animate-counter-pop">
            ₹{formatTabularNumber(metrics.cashTotal)}
          </p>
        </Card>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {(
          [
            { id: "clients", label: `Clients (${clients.length})` },
            { id: "payments", label: `Cash Payments (${payments.length})` },
            { id: "audit", label: `Global Audit Logs (${auditLogs.length})` },
            { id: "settings", label: "System Settings" },
          ] as Array<{ id: AdminTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`control-radius px-4 py-2 text-xs font-semibold transition-premium cursor-pointer ${
              activeTab === tab.id
                ? "bg-[#5865F2] text-white shadow-sm"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === "clients" && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 control-radius border border-slate-200 bg-white px-3 py-2 sm:w-80">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search organization, owner, or email..."
                className="w-full bg-transparent text-xs text-slate-800 focus:outline-none"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | SubscriptionStatus)
              }
              aria-label="Filter by subscription status"
              className="control-radius border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="pending_activation">Pending Activation</option>
              <option value="expired">Expired</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>

          {filteredClients.length === 0 ? (
            <EmptyState
              icon={<Building2 className="h-6 w-6" />}
              title="No Clients Registered"
              description="Register your first tenant organization to issue login credentials, cash subscription dates, and internal receipts."
              action={
                <Button onClick={() => setRegisterModalOpen(true)}>
                  <UserPlus className="h-4 w-4" />
                  Register First Client
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider">
                    <th className="py-3 pr-4">Organization</th>
                    <th className="py-3 pr-4">Contact</th>
                    <th className="py-3 pr-4">Plan</th>
                    <th className="py-3 pr-4">Expires</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 text-right">Manage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredClients.map((c) => {
                    const sub = subscriptionMap.get(c.id);
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/80">
                        <td className="py-3 pr-4 font-semibold text-slate-900">
                          {c.organizationName}
                        </td>
                        <td className="py-3 pr-4 text-slate-600">
                          {c.name} · {c.email}
                        </td>
                        <td className="py-3 pr-4 text-slate-700">
                          {sub?.planName ?? "—"}
                        </td>
                        <td className="py-3 pr-4 tabular-nums-mono text-slate-700">
                          {sub?.expiresAt ?? "—"}
                        </td>
                        <td className="py-3 pr-4">
                          <Badge
                            tone={
                              c.subscriptionStatus === "active"
                                ? "success"
                                : c.subscriptionStatus === "suspended"
                                  ? "danger"
                                  : "amber"
                            }
                          >
                            {c.subscriptionStatus.replace("_", " ")}
                          </Badge>
                        </td>
                        <td className="py-3 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedClientId(c.id)}
                          >
                            Manage
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === "payments" && (
        <Card className="p-6">
          {payments.length === 0 ? (
            <EmptyState
              icon={<Receipt className="h-6 w-6" />}
              title="No Cash Payments Recorded"
              description="Manual cash receipts appear here when registering or renewing tenant subscriptions."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase tracking-wider">
                    <th className="py-3 pr-4">Receipt</th>
                    <th className="py-3 pr-4">Organization</th>
                    <th className="py-3 pr-4">Amount</th>
                    <th className="py-3 pr-4">Date</th>
                    <th className="py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => {
                    const client = clientMap.get(p.tenantId);
                    return (
                      <tr key={p.id}>
                        <td className="py-3 pr-4 tabular-nums-mono font-semibold text-slate-900">
                          {p.receiptNumber}
                        </td>
                        <td className="py-3 pr-4 text-slate-700">
                          {client?.organizationName ?? p.tenantId}
                        </td>
                        <td className="py-3 pr-4 tabular-nums-mono font-semibold text-[#10B981]">
                          ₹{formatTabularNumber(p.amountInr)}
                        </td>
                        <td className="py-3 pr-4 tabular-nums-mono text-slate-600">
                          {new Date(p.receivedAt).toLocaleDateString("en-IN")}
                        </td>
                        <td className="py-3 text-right">
                          {client && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setReceiptTarget({ payment: p, client })
                              }
                            >
                              View Receipt
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === "audit" && (
        <Card className="p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Activity className="h-4 w-4 text-[#5865F2]" />
              Global Audit Trail
            </div>
            {auditLogs.length > 0 && (
              <Button size="sm" variant="outline" onClick={exportAuditLogsCsv}>
                <Download className="h-3.5 w-3.5" />
                Export Audit CSV
              </Button>
            )}
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No audit records logged yet.</p>
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-none border border-slate-200 px-4 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[#5865F2]">
                      {log.action}
                    </span>
                    <span className="mx-2 text-slate-300">•</span>
                    <span className="text-slate-800">{log.summary}</span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Actor: {log.actorEmail} ({log.actorRole})
                      {log.tenantId ? ` · Tenant: ${log.tenantId}` : ""}
                    </p>
                  </div>
                  <span className="tabular-nums-mono text-[11px] text-slate-500 shrink-0">
                    {new Date(log.createdAt).toLocaleString("en-IN")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === "settings" && sysSettings && (
        <Card className="p-6 max-w-xl">
          <form onSubmit={handleSaveSystemSettings} className="space-y-4">
            <div className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Settings className="h-4 w-4 text-[#5865F2]" />
              Global System Settings
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Platform Name
              </label>
              <input
                type="text"
                value={sysSettings.platformName}
                onChange={(e) =>
                  setSysSettings({
                    ...sysSettings,
                    platformName: e.target.value,
                  })
                }
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Default Subscription Duration (Days)
              </label>
              <input
                type="number"
                min={1}
                max={365}
                value={sysSettings.defaultTrialDays}
                onChange={(e) =>
                  setSysSettings({
                    ...sysSettings,
                    defaultTrialDays: Number(e.target.value),
                  })
                }
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm tabular-nums-mono"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={sysSettings.maintenanceMode}
                onChange={(e) =>
                  setSysSettings({
                    ...sysSettings,
                    maintenanceMode: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded accent-[#5865F2]"
              />
              Maintenance Mode Notice
            </label>

            <p className="text-[11px] text-slate-500">
              Public self-registration is permanently disabled; all tenant
              accounts are provisioned by the Super Admin.
            </p>

            <Button type="submit">Save System Settings</Button>
          </form>
        </Card>
      )}

      <ClientRegistrationModal
        open={registerModalOpen}
        actor={session}
        onClose={() => setRegisterModalOpen(false)}
        onCreated={async (res) => {
          setRegisterModalOpen(false);
          await loadAll();
          if (res.payment) {
            setReceiptTarget({ payment: res.payment, client: res.client });
          }
        }}
      />

      <ClientDetailsDrawer
        key={selectedClient?.id ?? "none"}
        client={selectedClient}
        subscription={selectedSubscription}
        actor={session}
        onClose={() => setSelectedClientId(null)}
        onUpdated={loadAll}
        onOpenReceipt={(payment, client) =>
          setReceiptTarget({ payment, client })
        }
      />

      <PaymentReceiptModal
        payment={receiptTarget?.payment ?? null}
        client={receiptTarget?.client ?? null}
        onClose={() => setReceiptTarget(null)}
      />
    </div>
  );
}
