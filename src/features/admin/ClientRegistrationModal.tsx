"use client";

import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Copy, RefreshCw, UserPlus, X } from "lucide-react";
import {
  createClientAccountSchema,
  type CreateClientAccountInput,
} from "@/domain/schemas";
import type {
  ManualPaymentRecord,
  SessionPayload,
  TenantClient,
} from "@/domain/types";
import { clientRepository } from "@/repositories";
import { Button } from "@/components/ui/primitives";
import { useToast } from "@/components/providers/AppProviders";

function generateStrongTempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$";
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function addMonthsIso(startIsoDate: string, months: number): string {
  const parts = startIsoDate.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    const d = new Date();
    d.setUTCMonth(d.getUTCMonth() + months);
    return d.toISOString().slice(0, 10);
  }
  const [y, m, d] = parts;
  const target = new Date(Date.UTC(y, m - 1 + months, d));
  return target.toISOString().slice(0, 10);
}

export function ClientRegistrationModal({
  open,
  actor,
  onClose,
  onCreated,
}: {
  open: boolean;
  actor: SessionPayload;
  onClose: () => void;
  onCreated: (result: {
    client: TenantClient;
    payment: ManualPaymentRecord | null;
  }) => void;
}) {
  const { pushToast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const today = new Date().toISOString().slice(0, 10);

  const form = useForm<CreateClientAccountInput>({
    resolver: zodResolver(createClientAccountSchema),
    defaultValues: {
      name: "",
      organizationName: "",
      email: "",
      phone: "",
      temporaryPassword: "",
      planName: "Enterprise Annual",
      durationMonths: 12,
      startDate: today,
      expiresAt: addMonthsIso(today, 12),
      activateImmediately: true,
      cashAmountInr: 24999,
      paymentNotes: "",
    },
  });

  if (!open) return null;

  function handleDurationChange(months: number) {
    const safeMonths = Number.isFinite(months) && months >= 1 ? months : 1;
    form.setValue("durationMonths", safeMonths);
    const start = form.getValues("startDate") || today;
    form.setValue("expiresAt", addMonthsIso(start, safeMonths));
  }

  async function onSubmit(values: CreateClientAccountInput) {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const created = await clientRepository.createClientWithSubscription(
        values,
        actor
      );
      pushToast({
        title: "Client Registered",
        description: `${created.client.organizationName} provisioned securely.`,
        variant: "success",
      });
      form.reset();
      onCreated({ client: created.client, payment: created.payment });
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Failed to register client."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="card-surface w-full max-w-2xl bg-white p-7 my-8">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <UserPlus className="h-5 w-5 text-[#5865F2]" />
            <h2 className="text-lg font-bold tracking-tight text-slate-900">
              Register New Tenant Client
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-none p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {submitError && (
          <div className="mt-4 control-radius border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {submitError}
          </div>
        )}

        <form onSubmit={form.handleSubmit(onSubmit)} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Organization Name
              </label>
              <input
                type="text"
                {...form.register("organizationName")}
                placeholder="Lucknow Constituency Ops"
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {form.formState.errors.organizationName && (
                <p className="mt-1 text-xs text-red-600">
                  {form.formState.errors.organizationName.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Primary Contact Name
              </label>
              <input
                type="text"
                {...form.register("name")}
                placeholder="Rajesh Verma"
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {form.formState.errors.name && (
                <p className="mt-1 text-xs text-red-600">
                  {form.formState.errors.name.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Login Email
              </label>
              <input
                type="email"
                {...form.register("email")}
                placeholder="client@organization.org"
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {form.formState.errors.email && (
                <p className="mt-1 text-xs text-red-600">
                  {form.formState.errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Phone (Optional)
              </label>
              <input
                type="text"
                {...form.register("phone")}
                placeholder="+91 9876543210"
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {form.formState.errors.phone && (
                <p className="mt-1 text-xs text-red-600">
                  {form.formState.errors.phone.message}
                </p>
              )}
            </div>
          </div>

          {/* Temporary Password */}
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Temporary Password (hashed via PBKDF2; never stored plaintext)
            </label>
            <div className="mt-1 flex gap-2">
              <input
                type="text"
                {...form.register("temporaryPassword")}
                placeholder="Minimum 8 characters"
                className="flex-1 control-radius border border-slate-200 px-3 py-2 text-sm tabular-nums-mono focus:border-[#5865F2] focus:outline-none"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  form.setValue("temporaryPassword", generateStrongTempPassword(), {
                    shouldValidate: true,
                  })
                }
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Generate
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const val = form.getValues("temporaryPassword");
                  if (!val) return;
                  navigator.clipboard?.writeText(val);
                  pushToast({ title: "Temporary password copied" });
                }}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
            {form.formState.errors.temporaryPassword && (
              <p className="mt-1 text-xs text-red-600">
                {form.formState.errors.temporaryPassword.message}
              </p>
            )}
          </div>

          {/* Subscription & Cash Payment */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Plan Name
              </label>
              <input
                type="text"
                {...form.register("planName")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Duration (Months)
              </label>
              <input
                type="number"
                min={1}
                max={60}
                {...form.register("durationMonths", {
                  valueAsNumber: true,
                  onChange: (e) => handleDurationChange(Number(e.target.value)),
                })}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm tabular-nums-mono focus:border-[#5865F2] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Cash Collected (₹)
              </label>
              <input
                type="number"
                min={0}
                {...form.register("cashAmountInr", { valueAsNumber: true })}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm tabular-nums-mono focus:border-[#5865F2] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Start Date
              </label>
              <input
                type="date"
                {...form.register("startDate", {
                  onChange: (e) => {
                    const months = form.getValues("durationMonths") || 1;
                    form.setValue(
                      "expiresAt",
                      addMonthsIso(e.target.value, months)
                    );
                  },
                })}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm tabular-nums-mono focus:border-[#5865F2] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Expiration Date
              </label>
              <input
                type="date"
                {...form.register("expiresAt")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm tabular-nums-mono focus:border-[#5865F2] focus:outline-none"
              />
            </div>

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  {...form.register("activateImmediately")}
                  className="h-4 w-4 rounded accent-[#5865F2]"
                />
                Activate Immediately
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Cash Payment Notes
            </label>
            <input
              type="text"
              {...form.register("paymentNotes")}
              placeholder="e.g., Cash handed over at district office"
              className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Provisioning..." : "Create Client & Record Cash"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
