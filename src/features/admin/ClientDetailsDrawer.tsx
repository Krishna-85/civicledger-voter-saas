"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  KeyRound,
  PauseCircle,
  Receipt,
  RefreshCw,
  X,
} from "lucide-react";
import type {
  AuditLogRecord,
  ManualPaymentRecord,
  SessionPayload,
  SubscriptionRecord,
  SubscriptionStatus,
  TenantClient,
} from "@/domain/types";
import { auditRepository } from "@/repositories";
import { clientRepository } from "@/repositories";
import { subscriptionRepository } from "@/repositories";
import { formatTabularNumber } from "@/lib/utils";
import { Badge, Button } from "@/components/ui/primitives";
import { useToast } from "@/components/providers/AppProviders";

export function ClientDetailsDrawer({
  client,
  subscription,
  actor,
  onClose,
  onUpdated,
  onOpenReceipt,
}: {
  client: TenantClient | null;
  subscription: SubscriptionRecord | null;
  actor: SessionPayload;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onOpenReceipt: (payment: ManualPaymentRecord, client: TenantClient) => void;
}) {
  const { pushToast } = useToast();
  const [name, setName] = useState(client?.name ?? "");
  const [organizationName, setOrganizationName] = useState(
    client?.organizationName ?? ""
  );
  const [phone, setPhone] = useState(client?.phone ?? "");

  const [renewMonths, setRenewMonths] = useState(12);
  const [renewCashInr, setRenewCashInr] = useState(24999);
  const [renewNotes, setRenewNotes] = useState("");
  const [newClientPassword, setNewClientPassword] = useState("");

  const [payments, setPayments] = useState<ManualPaymentRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!client) return;
    let active = true;
    Promise.all([
      subscriptionRepository.listPaymentsByTenant(client.id),
      auditRepository.listByTenant(client.id, 30),
    ])
      .then(([p, l]) => {
        if (active) {
          setPayments(p);
          setLogs(l);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client]);

  if (!client || !subscription) return null;

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!client) return;
    setBusy(true);
    try {
      await clientRepository.updateClientProfile(client.id, {
        name: name.trim(),
        organizationName: organizationName.trim(),
        phone: phone.trim() || undefined,
      });
      await auditRepository.record({
        tenantId: client.id,
        actorUserId: actor.userId,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: "client.profile_updated",
        entityType: "client",
        entityId: client.id,
        summary: `Updated profile for "${organizationName.trim()}"`,
      });
      pushToast({ title: "Client Profile Updated", variant: "success" });
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(nextStatus: SubscriptionStatus) {
    if (!subscription) return;
    setBusy(true);
    try {
      await subscriptionRepository.updateStatus(
        subscription.id,
        nextStatus,
        actor
      );
      pushToast({
        title: `Subscription marked ${nextStatus.replace("_", " ")}`,
        variant: "success",
      });
      await onUpdated();
    } finally {
      setBusy(false);
    }
  }

  async function handleRenew(e: React.FormEvent) {
    e.preventDefault();
    if (!subscription || !client) return;
    setBusy(true);
    try {
      const base =
        new Date(subscription.expiresAt).getTime() > Date.now()
          ? new Date(subscription.expiresAt)
          : new Date();
      base.setMonth(base.getMonth() + renewMonths);
      const result = await subscriptionRepository.renewSubscription(
        subscription.id,
        {
          durationMonths: renewMonths,
          newExpiresAt: base.toISOString().slice(0, 10),
          cashAmountInr: renewCashInr,
          notes: renewNotes.trim() || undefined,
        },
        actor
      );
      pushToast({
        title: "Subscription Renewed",
        description: `Cash receipt ${result.payment.receiptNumber} generated.`,
        variant: "success",
      });
      setRenewNotes("");
      await onUpdated();
      onOpenReceipt(result.payment, client);
    } finally {
      setBusy(false);
    }
  }

  async function handleResetClientPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!client) return;
    setBusy(true);
    try {
      await clientRepository.resetClientPassword(
        client.id,
        newClientPassword,
        actor
      );
      setNewClientPassword("");
      pushToast({
        title: "Client Password Updated",
        description: `Updated login credentials for ${client.email}.`,
        variant: "success",
      });
      await onUpdated();
    } catch (error) {
      pushToast({
        title: "Password Reset Failed",
        description:
          error instanceof Error ? error.message : "Could not reset password.",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs">
      <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-2xl space-y-6">
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">
              {client.organizationName}
            </h2>
            <p className="text-xs text-slate-500">{client.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-none p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Subscription Controls */}
        <section className="rounded-none border border-slate-200 bg-slate-50/70 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Subscription Status
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">
                {subscription.planName} · Expires{" "}
                <span className="tabular-nums-mono">{subscription.expiresAt}</span>
              </p>
            </div>
            <Badge
              tone={
                subscription.status === "active"
                  ? "success"
                  : subscription.status === "suspended"
                    ? "danger"
                    : "amber"
              }
            >
              {subscription.status.replace("_", " ")}
            </Badge>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="success"
              disabled={busy || subscription.status === "active"}
              onClick={() => handleStatusChange("active")}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Activate / Reactivate
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || subscription.status === "suspended"}
              onClick={() => handleStatusChange("suspended")}
            >
              <PauseCircle className="h-3.5 w-3.5" />
              Suspend
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || subscription.status === "expired"}
              onClick={() => handleStatusChange("expired")}
            >
              <Clock className="h-3.5 w-3.5" />
              Mark Expired
            </Button>
          </div>
        </section>

        {/* Renew with Cash Payment */}
        <form
          onSubmit={handleRenew}
          className="rounded-none border border-slate-200 p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-[#5865F2]" />
            Renew Subscription (Cash Payment)
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-600">
                Extend Months
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={renewMonths}
                onChange={(e) => setRenewMonths(Number(e.target.value))}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-1.5 text-sm tabular-nums-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600">
                Cash Amount (₹)
              </label>
              <input
                type="number"
                min={0}
                value={renewCashInr}
                onChange={(e) => setRenewCashInr(Number(e.target.value))}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-1.5 text-sm tabular-nums-mono"
              />
            </div>
          </div>
          <input
            type="text"
            value={renewNotes}
            onChange={(e) => setRenewNotes(e.target.value)}
            placeholder="Renewal cash payment notes"
            className="w-full control-radius border border-slate-200 px-3 py-1.5 text-sm"
          />
          <Button type="submit" size="sm" disabled={busy}>
            Record Cash &amp; Renew
          </Button>
        </form>

        {/* Profile Editor */}
        <form
          onSubmit={handleSaveProfile}
          className="rounded-none border border-slate-200 p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-900">
            Client Profile Details
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs text-slate-600">
                Organization Name
              </label>
              <input
                type="text"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600">
                Contact Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-1.5 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-600">Phone</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 w-full control-radius border border-slate-200 px-3 py-1.5 text-sm"
            />
          </div>
          <Button type="submit" size="sm" variant="outline" disabled={busy}>
            Save Profile Changes
          </Button>
        </form>

        {/* Super Admin Password Control */}
        <form
          onSubmit={handleResetClientPassword}
          className="rounded-none border border-slate-200 p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#5865F2]" />
            Reset Client Login Password
          </h3>
          <p className="text-xs text-slate-500">
            Client signs in at <span className="font-mono">/login</span> using{" "}
            <span className="font-semibold text-slate-700">{client.email}</span>{" "}
            and the password you issue here.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              minLength={8}
              required
              value={newClientPassword}
              onChange={(e) => setNewClientPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="flex-1 control-radius border border-slate-200 px-3 py-1.5 text-sm tabular-nums-mono"
            />
            <Button type="submit" size="sm" disabled={busy}>
              Update Password
            </Button>
          </div>
        </form>

        {/* Cash Payments */}
        <section className="space-y-2">
          <h3 className="text-sm font-bold text-slate-900">
            Cash Payment Receipts ({payments.length})
          </h3>
          {payments.length === 0 ? (
            <p className="text-xs text-slate-500">No payments recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {payments.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-none border border-slate-200 px-3 py-2 text-xs"
                >
                  <div>
                    <p className="tabular-nums-mono font-semibold text-slate-900">
                      {p.receiptNumber} · ₹{formatTabularNumber(p.amountInr)}
                    </p>
                    <p className="text-slate-500">
                      {new Date(p.receivedAt).toLocaleString("en-IN")}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenReceipt(p, client)}
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    Receipt
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Client Activity Logs */}
        <section className="space-y-2">
          <h3 className="text-sm font-bold text-slate-900">
            Client Activity Logs ({logs.length})
          </h3>
          {logs.length === 0 ? (
            <p className="text-xs text-slate-500">No client activity yet.</p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-none border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">
                      {log.action}
                    </span>
                    <span className="tabular-nums-mono text-[11px] text-slate-500">
                      {new Date(log.createdAt).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-600">{log.summary}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
