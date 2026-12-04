"use client";

import React, { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Save, Trash2, X } from "lucide-react";
import type { VoterRecord } from "@/domain/types";
import { voterInputSchema, type VoterInput } from "@/domain/schemas";
import { canDeleteVoters } from "@/lib/auth/rbac";
import { settingsRepository } from "@/repositories";
import { voterRepository } from "@/repositories";
import { auditRepository } from "@/repositories";
import { useToast } from "@/components/providers/AppProviders";
import { Badge, Button } from "@/components/ui/primitives";
import type { SessionPayload } from "@/domain/types";

export function VoterFormDrawer({
  open,
  tenantId,
  session,
  editingVoter,
  onClose,
  onSaved,
}: {
  open: boolean;
  tenantId: string;
  session: SessionPayload;
  editingVoter: VoterRecord | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { pushToast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [duplicates, setDuplicates] = useState<VoterRecord[]>([]);

  const form = useForm({
    resolver: zodResolver(voterInputSchema),
    defaultValues: {
      voterName: "",
      epicId: "",
      relativeName: "",
      relationType: "father",
      age: undefined as number | undefined,
      gender: "unspecified",
      state: "",
      district: "",
      constituency: "",
      pollingStation: "",
      boothNumber: "",
      partNumber: "",
      serialNumber: "",
      village: "",
      houseNumber: "",
      address: "",
      mobileNumber: "",
      dataSource: "manual",
      status: "active",
      outreachStatus: "pending",
      fieldNotes: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    setDuplicates([]);
    if (editingVoter) {
      form.reset({
        voterName: editingVoter.voterName,
        epicId: editingVoter.epicId ?? "",
        relativeName: editingVoter.relativeName,
        relationType: editingVoter.relationType,
        age: editingVoter.age,
        gender: editingVoter.gender,
        state: editingVoter.state,
        district: editingVoter.district,
        constituency: editingVoter.constituency,
        pollingStation: editingVoter.pollingStation,
        boothNumber: editingVoter.boothNumber,
        partNumber: editingVoter.partNumber,
        serialNumber: editingVoter.serialNumber,
        village: editingVoter.village,
        houseNumber: editingVoter.houseNumber,
        address: editingVoter.address,
        mobileNumber: editingVoter.mobileNumber ?? "",
        dataSource: editingVoter.dataSource,
        status: editingVoter.status,
        outreachStatus: editingVoter.outreachStatus ?? "pending",
        fieldNotes: editingVoter.fieldNotes ?? "",
      });
    } else {
      settingsRepository
        .getTenantSettings(tenantId)
        .then((settings) => {
          form.reset({
            voterName: "",
            epicId: "",
            relativeName: "",
            relationType: "father",
            age: undefined,
            gender: "unspecified",
            state: settings.defaultState || "",
            district: settings.defaultDistrict || "",
            constituency: settings.defaultConstituency || "",
            pollingStation: "",
            boothNumber: "",
            partNumber: "",
            serialNumber: "",
            village: "",
            houseNumber: "",
            address: "",
            mobileNumber: "",
            dataSource: "manual",
            status: "active",
            outreachStatus: "pending",
            fieldNotes: "",
          });
        })
        .catch(() => undefined);
    }
  }, [open, editingVoter, tenantId, form]);

  const watchedName = form.watch("voterName");
  const watchedEpic = form.watch("epicId");
  const watchedBooth = form.watch("boothNumber");
  const watchedSerial = form.watch("serialNumber");
  const watchedRelative = form.watch("relativeName");

  useEffect(() => {
    if (!open) return;
    const hasSignal =
      (watchedEpic && watchedEpic.trim().length >= 5) ||
      (watchedName.trim().length >= 2 && watchedBooth.trim().length >= 1);
    if (!hasSignal) {
      setDuplicates([]);
      return;
    }
    const timer = setTimeout(() => {
      voterRepository
        .findPotentialDuplicates(
          tenantId,
          {
            epicId: watchedEpic ?? "",
            voterName: watchedName,
            relativeName: watchedRelative,
            boothNumber: watchedBooth,
            serialNumber: watchedSerial ?? "",
          },
          editingVoter?.id
        )
        .then(setDuplicates)
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [
    open,
    tenantId,
    watchedName,
    watchedEpic,
    watchedBooth,
    watchedSerial,
    watchedRelative,
    editingVoter?.id,
  ]);

  if (!open) return null;

  async function onSubmit(rawValues: VoterInput) {
    setSubmitting(true);
    try {
      if (editingVoter) {
        const updated = await voterRepository.update(
          tenantId,
          editingVoter.id,
          rawValues
        );
        await auditRepository.record({
          tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "voter.updated",
          entityType: "voter",
          entityId: updated.id,
          summary: `Updated voter "${updated.voterName}" (Booth ${updated.boothNumber})`,
        });
        pushToast({ title: "Voter Updated", variant: "success" });
      } else {
        const created = await voterRepository.create(tenantId, rawValues);
        await auditRepository.record({
          tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "voter.created",
          entityType: "voter",
          entityId: created.id,
          summary: `Added voter "${created.voterName}" (Booth ${created.boothNumber})`,
        });
        pushToast({ title: "Voter Added to Local DB", variant: "success" });
      }
      onSaved();
      onClose();
    } catch (error) {
      pushToast({
        title: "Save Failed",
        description:
          error instanceof Error ? error.message : "Could not save voter.",
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteSingle() {
    if (!editingVoter || !canDeleteVoters(session.role)) return;
    setSubmitting(true);
    try {
      await voterRepository.deleteMany(tenantId, [editingVoter.id]);
      await auditRepository.record({
        tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "voter.deleted",
        entityType: "voter",
        entityId: editingVoter.id,
        summary: `Deleted voter "${editingVoter.voterName}" (Booth ${editingVoter.boothNumber})`,
      });
      pushToast({ title: "Voter Deleted", variant: "success" });
      onSaved();
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  const errors = form.formState.errors;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl border-l border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">
              {editingVoter ? "Edit Voter Record" : "Add New Voter"}
            </h2>
            <p className="text-xs text-slate-500">
              Data-minimized electoral roll fields stored locally in IndexedDB.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-none p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={form.handleSubmit((v) => onSubmit(v as VoterInput))}
          className="flex-1 overflow-y-auto p-6 space-y-5"
        >
          {duplicates.length > 0 && (
            <div className="rounded-none border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-2">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Potential Duplicate Match Detected ({duplicates.length})
              </div>
              <ul className="space-y-1">
                {duplicates.slice(0, 3).map((d) => (
                  <li key={d.id} className="flex items-center justify-between">
                    <span>
                      {d.voterName} (Rel: {d.relativeName}) · Booth{" "}
                      {d.boothNumber}
                    </span>
                    <Badge tone="amber">{d.epicId || `S.No ${d.serialNumber}`}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Voter Name *
              </label>
              <input
                type="text"
                {...form.register("voterName")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.voterName && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.voterName.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                EPIC / Voter ID
              </label>
              <input
                type="text"
                placeholder="ABC1234567"
                {...form.register("epicId")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm uppercase focus:border-[#5865F2] focus:outline-none"
              />
              {errors.epicId && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.epicId.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Relative Name *
              </label>
              <input
                type="text"
                {...form.register("relativeName")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.relativeName && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.relativeName.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Relation Type
              </label>
              <select
                {...form.register("relationType")}
                className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              >
                <option value="father">Father</option>
                <option value="mother">Mother</option>
                <option value="spouse">Spouse</option>
                <option value="guardian">Guardian</option>
                <option value="other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Age (18–120)
              </label>
              <input
                type="number"
                min={18}
                max={120}
                {...form.register("age", {
                  setValueAs: (v) =>
                    v === "" || v === null || Number.isNaN(Number(v))
                      ? undefined
                      : Number(v),
                })}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.age && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.age.message}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Gender
              </label>
              <select
                {...form.register("gender")}
                className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
                <option value="unspecified">Unspecified</option>
              </select>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                State *
              </label>
              <input
                type="text"
                {...form.register("state")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.state && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.state.message}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                District *
              </label>
              <input
                type="text"
                {...form.register("district")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.district && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.district.message}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Constituency *
              </label>
              <input
                type="text"
                {...form.register("constituency")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.constituency && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.constituency.message}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Booth Number *
              </label>
              <input
                type="text"
                {...form.register("boothNumber")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.boothNumber && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.boothNumber.message}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Part Number
              </label>
              <input
                type="text"
                {...form.register("partNumber")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Serial Number
              </label>
              <input
                type="text"
                {...form.register("serialNumber")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Polling Station *
              </label>
              <input
                type="text"
                {...form.register("pollingStation")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.pollingStation && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.pollingStation.message}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Village / Locality *
              </label>
              <input
                type="text"
                {...form.register("village")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.village && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.village.message}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                House Number
              </label>
              <input
                type="text"
                {...form.register("houseNumber")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Mobile Number
              </label>
              <input
                type="text"
                placeholder="9876543210"
                {...form.register("mobileNumber")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
              {errors.mobileNumber && (
                <p className="mt-1 text-xs text-red-600">
                  {errors.mobileNumber.message}
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
              Full Address
            </label>
            <input
              type="text"
              {...form.register("address")}
              className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Verification Status
              </label>
              <select
                {...form.register("status")}
                className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              >
                <option value="active">Active</option>
                <option value="verified">Verified</option>
                <option value="flagged_duplicate">Flagged Duplicate</option>
                <option value="archived">Archived</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Outreach Status
              </label>
              <select
                {...form.register("outreachStatus")}
                className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              >
                <option value="pending">Pending</option>
                <option value="contacted">Contacted</option>
                <option value="slip_delivered">Slip Delivered</option>
                <option value="assistance_needed">Needs Assistance</option>
                <option value="shifted">Shifted / Away</option>
                <option value="outstation_migrant">Outstation Migrant</option>
                <option value="deceased_unavailable">Deceased / Unavailable</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Data Source
              </label>
              <select
                {...form.register("dataSource")}
                className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              >
                <option value="manual">Manual Entry</option>
                <option value="field_survey">Field Survey</option>
                <option value="csv_import">CSV Import</option>
                <option value="xlsx_import">XLSX Import</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
                Field Correction Note
              </label>
              <input
                type="text"
                placeholder="e.g. EPIC missing, shifted to Ward 4..."
                {...form.register("fieldNotes")}
                className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <div>
              {editingVoter && canDeleteVoters(session.role) && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={handleDeleteSingle}
                  className="text-red-600 border-red-200 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete Voter
                </Button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                <Save className="h-4 w-4" />
                {submitting
                  ? "Saving..."
                  : editingVoter
                    ? "Save Changes"
                    : "Create Voter"}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
