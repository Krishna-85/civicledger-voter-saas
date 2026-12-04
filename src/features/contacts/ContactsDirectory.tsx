"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Contact,
  Download,
  Edit3,
  FileSpreadsheet,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import type {
  ContactCategory,
  ContactRecord,
  SessionPayload,
} from "@/domain/types";
import { canDeleteVoters, canEditVoters } from "@/lib/auth/rbac";
import { auditRepository, contactRepository } from "@/repositories";
import {
  buildContactShareMessage,
  exportRowsToCsv,
  exportRowsToExcel,
  exportTableToPdf,
  openWhatsAppShare,
} from "@/lib/export-share";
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

const CATEGORY_TONES: Record<
  ContactCategory,
  "neutral" | "brand" | "success" | "amber"
> = {
  resident: "neutral",
  volunteer: "brand",
  key_contact: "success",
  senior_citizen: "amber",
  family_head: "brand",
};

function ContactsDirectoryInner({
  session,
}: {
  session: SessionPayload & { tenantId: string };
}) {
  const t = useTranslations("contacts");
  const tExports = useTranslations("exports");
  const { pushToast } = useToast();

  const allowEdit = canEditVoters(session.role);
  const allowDelete = canDeleteVoters(session.role);
  const orgName = session.tenantName ?? "CivicLedger Workspace";

  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchText, setSearchText] = useState("");
  const [boothFilter, setBoothFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"" | ContactCategory>("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ContactRecord | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [address, setAddress] = useState("");
  const [village, setVillage] = useState("");
  const [boothNumber, setBoothNumber] = useState("");
  const [category, setCategory] = useState<ContactCategory>("resident");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  const [waTarget, setWaTarget] = useState<ContactRecord | null>(null);
  const [waMessage, setWaMessage] = useState("");
  const [waTemplate, setWaTemplate] = useState<
    "contact_card" | "booth_reminder" | "help_desk" | "custom"
  >("contact_card");

  const loadAll = useCallback(async () => {
    const items = await contactRepository.listByTenant(session.tenantId);
    setContacts(items);
    setLoading(false);
  }, [session.tenantId]);

  useEffect(() => {
    let active = true;
    contactRepository
      .listByTenant(session.tenantId)
      .then((items) => {
        if (!active) return;
        setContacts(items);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session.tenantId]);

  const filteredContacts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const bFilter = boothFilter.trim().toLowerCase();
    return contacts.filter((c) => {
      if (categoryFilter && c.category !== categoryFilter) return false;
      if (bFilter && !c.boothNumber.toLowerCase().includes(bFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        c.normalizedName.includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.whatsappNumber?.toLowerCase().includes(q) ?? false) ||
        c.address.toLowerCase().includes(q) ||
        c.village.toLowerCase().includes(q) ||
        c.boothNumber.toLowerCase().includes(q) ||
        (c.notes?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [contacts, searchText, boothFilter, categoryFilter]);

  const summary = useMemo(() => {
    const boothSet = new Set(
      contacts.map((c) => c.boothNumber).filter(Boolean)
    );
    return {
      total: contacts.length,
      volunteers: contacts.filter((c) => c.category === "volunteer").length,
      keyContacts: contacts.filter((c) => c.category === "key_contact").length,
      booths: boothSet.size,
    };
  }, [contacts]);

  function openCreateModal() {
    setEditing(null);
    setFullName("");
    setPhone("");
    setWhatsappNumber("");
    setAddress("");
    setVillage("");
    setBoothNumber("");
    setCategory("resident");
    setNotes("");
    setModalOpen(true);
  }

  function openEditModal(contact: ContactRecord) {
    setEditing(contact);
    setFullName(contact.fullName);
    setPhone(contact.phone);
    setWhatsappNumber(contact.whatsappNumber ?? "");
    setAddress(contact.address);
    setVillage(contact.village);
    setBoothNumber(contact.boothNumber);
    setCategory(contact.category);
    setNotes(contact.notes ?? "");
    setModalOpen(true);
  }

  function buildTemplateText(
    contact: ContactRecord,
    tpl: "contact_card" | "booth_reminder" | "help_desk" | "custom"
  ): string {
    if (tpl === "booth_reminder") {
      return [
        `Namaste ${contact.fullName} ji,`,
        `This is a polling information update from *${orgName}*.`,
        contact.boothNumber
          ? `Your Polling Booth No: *${contact.boothNumber}*${contact.village ? ` (${contact.village})` : ""}.`
          : "",
        `Please carry a valid Photo ID / Voter Card on polling day.`,
      ]
        .filter(Boolean)
        .join("\n");
    }
    if (tpl === "help_desk") {
      return [
        `Namaste ${contact.fullName} ji,`,
        `*${orgName}* Voter Assistance Desk is available to help with your Voter Slip or Polling Station details.`,
        contact.boothNumber ? `Booth #${contact.boothNumber}` : "",
        `Reply to this message if you need any assistance.`,
      ]
        .filter(Boolean)
        .join("\n");
    }
    if (tpl === "custom") {
      return `Namaste ${contact.fullName} ji,\n`;
    }
    return buildContactShareMessage(contact, orgName);
  }

  function openWhatsAppModal(contact: ContactRecord) {
    setWaTarget(contact);
    setWaTemplate("booth_reminder");
    setWaMessage(buildTemplateText(contact, "booth_reminder"));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        fullName,
        phone,
        whatsappNumber,
        address,
        village,
        boothNumber,
        category,
        notes,
      };
      if (editing) {
        const updated = await contactRepository.update(
          session.tenantId,
          editing.id,
          payload
        );
        await auditRepository.record({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "contact.updated",
          entityType: "contact",
          entityId: updated.id,
          summary: `Updated contact ${updated.fullName} (${updated.phone})`,
        });
        pushToast({ title: `Updated ${updated.fullName}`, variant: "success" });
      } else {
        const created = await contactRepository.create(
          session.tenantId,
          payload,
          session.userId
        );
        await auditRepository.record({
          tenantId: session.tenantId,
          actorUserId: session.userId,
          actorEmail: session.email,
          actorRole: session.role,
          action: "contact.created",
          entityType: "contact",
          entityId: created.id,
          summary: `Added contact ${created.fullName} (${created.phone})`,
        });
        pushToast({ title: `Added ${created.fullName}`, variant: "success" });
      }
      setModalOpen(false);
      await loadAll();
    } catch (error) {
      pushToast({
        title: "Save Failed",
        description:
          error instanceof Error ? error.message : "Could not save contact.",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(contact: ContactRecord) {
    if (!allowDelete) return;
    await contactRepository.delete(session.tenantId, contact.id);
    await auditRepository.record({
      tenantId: session.tenantId,
      actorUserId: session.userId,
      actorEmail: session.email,
      actorRole: session.role,
      action: "contact.deleted",
      entityType: "contact",
      entityId: contact.id,
      summary: `Deleted contact ${contact.fullName}`,
    });
    pushToast({ title: `Removed ${contact.fullName}` });
    await loadAll();
  }

  function handleExportExcel() {
    exportRowsToExcel({
      sheetName: "Contacts Directory",
      fileName: `civicledger-contacts-${new Date().toISOString().slice(0, 10)}.xlsx`,
      rows: filteredContacts.map((c, idx) => ({
        SNo: idx + 1,
        FullName: c.fullName,
        Mobile: c.phone,
        WhatsApp: c.whatsappNumber || c.phone,
        Address: c.address,
        Village: c.village,
        BoothNumber: c.boothNumber,
        Category: t(`categories.${c.category}`),
        Notes: c.notes ?? "",
      })),
    });
  }

  function handleExportCsv() {
    exportRowsToCsv({
      fileName: `civicledger-contacts-${new Date().toISOString().slice(0, 10)}.csv`,
      headers: [
        "S.No",
        "Full Name",
        "Mobile",
        "WhatsApp",
        "Address",
        "Village",
        "Booth #",
        "Category",
        "Notes",
      ],
      rows: filteredContacts.map((c, idx) => [
        idx + 1,
        c.fullName,
        c.phone,
        c.whatsappNumber || c.phone,
        c.address,
        c.village,
        c.boothNumber,
        t(`categories.${c.category}`),
        c.notes ?? "",
      ]),
    });
  }

  function handleExportPdf() {
    exportTableToPdf({
      title: t("title"),
      subtitle: `Filtered Contacts List (${filteredContacts.length} entries)`,
      organizationName: orgName,
      headers: [
        "S.No",
        "Name",
        "Mobile / WhatsApp",
        "Address & Village",
        "Booth",
        "Category",
        "Notes",
      ],
      rows: filteredContacts.map((c, idx) => [
        idx + 1,
        c.fullName,
        c.whatsappNumber && c.whatsappNumber !== c.phone
          ? `${c.phone} / WA: ${c.whatsappNumber}`
          : c.phone,
        `${c.address}${c.village ? `, ${c.village}` : ""}`,
        c.boothNumber || "—",
        t(`categories.${c.category}`),
        c.notes ?? "",
      ]),
    });
  }

  function handleShareListWhatsapp() {
    const preview = filteredContacts.slice(0, 20);
    const lines = [
      `*${orgName} — ${t("title")}*`,
      `Total: ${filteredContacts.length} contacts`,
      "",
      ...preview.map(
        (c, i) =>
          `${i + 1}. *${c.fullName}* · ${c.phone} · ${c.address}${c.boothNumber ? ` (Booth ${c.boothNumber})` : ""}`
      ),
    ];
    if (filteredContacts.length > preview.length) {
      lines.push(`...and ${filteredContacts.length - preview.length} more.`);
    }
    openWhatsAppShare(lines.join("\n"));
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {t("title")}
          </h1>
          <p className="text-sm text-slate-600">{t("subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportPdf}
            disabled={filteredContacts.length === 0}
          >
            <Printer className="h-4 w-4" />
            {tExports("exportPdf")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={handleExportExcel}
            disabled={filteredContacts.length === 0}
          >
            <FileSpreadsheet className="h-4 w-4" />
            {tExports("exportExcel")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            disabled={filteredContacts.length === 0}
          >
            <Download className="h-4 w-4" />
            CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleShareListWhatsapp}
            disabled={filteredContacts.length === 0}
            className="border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp List
          </Button>
          {allowEdit && (
            <Button onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              {t("addContact")}
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Total People</p>
          <p className="mt-1 tabular-nums-mono text-2xl font-bold text-slate-900">
            {formatTabularNumber(summary.total)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Volunteers</p>
          <p className="mt-1 tabular-nums-mono text-2xl font-bold text-[#5865F2]">
            {formatTabularNumber(summary.volunteers)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Key Contacts</p>
          <p className="mt-1 tabular-nums-mono text-2xl font-bold text-emerald-700">
            {formatTabularNumber(summary.keyContacts)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Booths Covered</p>
          <p className="mt-1 tabular-nums-mono text-2xl font-bold text-slate-900">
            {formatTabularNumber(summary.booths)}
          </p>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="w-full control-radius border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
            />
          </div>
          <input
            type="text"
            value={boothFilter}
            onChange={(e) => setBoothFilter(e.target.value)}
            placeholder="Filter Booth #"
            className="w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
          />
          <select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as "" | ContactCategory)
            }
            aria-label={t("category")}
            className="w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
          >
            <option value="">{t("allCategories")}</option>
            <option value="resident">{t("categories.resident")}</option>
            <option value="volunteer">{t("categories.volunteer")}</option>
            <option value="key_contact">{t("categories.key_contact")}</option>
            <option value="senior_citizen">{t("categories.senior_citizen")}</option>
            <option value="family_head">{t("categories.family_head")}</option>
          </select>
        </div>
      </Card>

      {/* Directory Grid */}
      {loading ? (
        <Skeleton className="h-80 rounded-none" />
      ) : filteredContacts.length === 0 ? (
        <EmptyState
          icon={<Contact className="h-6 w-6" />}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
          action={
            allowEdit ? (
              <Button onClick={openCreateModal}>
                <Plus className="h-4 w-4" />
                {t("addContact")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredContacts.map((c, idx) => (
            <Card key={c.id} staggerIndex={idx} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={CATEGORY_TONES[c.category]}>
                      {t(`categories.${c.category}`)}
                    </Badge>
                    {c.boothNumber && (
                      <Badge tone="neutral">Booth {c.boothNumber}</Badge>
                    )}
                  </div>
                  <h2 className="mt-2 truncate text-base font-bold text-slate-900">
                    {c.fullName}
                  </h2>
                  <p className="tabular-nums-mono text-xs font-semibold text-[#5865F2]">
                    {c.phone}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {allowEdit && (
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      aria-label={`Edit ${c.fullName}`}
                      className="rounded-none p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                  )}
                  {allowDelete && (
                    <button
                      type="button"
                      onClick={() => handleDelete(c)}
                      aria-label={`Delete ${c.fullName}`}
                      className="rounded-none p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-none bg-slate-50 border border-slate-100 px-3 py-2 text-xs text-slate-700 space-y-1">
                <p className="flex items-start gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <span>
                    {c.address}
                    {c.village ? `, ${c.village}` : ""}
                  </span>
                </p>
                {c.notes && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 rounded-none px-2 py-1 border border-amber-100">
                    {c.notes}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                <a
                  href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}
                  className="inline-flex flex-1 min-w-[90px] min-h-9 items-center justify-center gap-1 rounded-none border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                >
                  <Phone className="h-3.5 w-3.5 shrink-0" />
                  Call
                </a>
                <button
                  type="button"
                  onClick={() => openWhatsAppModal(c)}
                  className="inline-flex flex-1 min-w-[100px] min-h-9 items-center justify-center gap-1 rounded-none border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                >
                  <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openWhatsAppShare(
                      buildContactShareMessage(c, orgName),
                      c.whatsappNumber || c.phone
                    )
                  }
                  title="Send Contact Card immediately"
                  className="inline-flex flex-1 min-w-[100px] min-h-9 items-center justify-center gap-1 rounded-none border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5 shrink-0 text-[#5865F2]" />
                  Quick Send
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Add / Edit Contact Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
            onClick={() => setModalOpen(false)}
          />
          <Card className="relative z-10 w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? t("editContact") : t("addContact")}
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
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  {t("fullName")} *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Rajesh Kumar Verma"
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    {t("phone")} *
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9876543210"
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    {t("whatsappNumber")}
                  </label>
                  <input
                    type="tel"
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    placeholder="Same as mobile"
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  {t("address")} *
                </label>
                <input
                  type="text"
                  required
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House No, Street / Landmark"
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    {t("village")}
                  </label>
                  <input
                    type="text"
                    value={village}
                    onChange={(e) => setVillage(e.target.value)}
                    placeholder="Ward / Village"
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600">
                    {t("boothNumber")}
                  </label>
                  <input
                    type="text"
                    value={boothNumber}
                    onChange={(e) => setBoothNumber(e.target.value)}
                    placeholder="e.g. 101"
                    className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  {t("category")}
                </label>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as ContactCategory)
                  }
                  className="mt-1 w-full control-radius border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <option value="resident">{t("categories.resident")}</option>
                  <option value="volunteer">{t("categories.volunteer")}</option>
                  <option value="key_contact">{t("categories.key_contact")}</option>
                  <option value="senior_citizen">
                    {t("categories.senior_citizen")}
                  </option>
                  <option value="family_head">{t("categories.family_head")}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  {t("notes")}
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional operational remarks..."
                  className="mt-1 w-full control-radius border border-slate-200 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving..." : "Save Contact"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Direct WhatsApp Message Composer Modal */}
      {waTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/35 backdrop-blur-xs"
            onClick={() => setWaTarget(null)}
          />
          <Card className="relative z-10 w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageCircle className="h-5 w-5 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">
                  {t("whatsappModalTitle")}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setWaTarget(null)}
                className="rounded-none p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-none bg-slate-50 px-3 py-2 text-xs text-slate-700">
              To: <strong>{waTarget.fullName}</strong> ({waTarget.whatsappNumber || waTarget.phone})
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t("messageTemplate")}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["booth_reminder", "Booth Reminder"],
                    ["help_desk", "Help Desk"],
                    ["contact_card", "Contact Card"],
                    ["custom", "Custom"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setWaTemplate(key);
                      setWaMessage(buildTemplateText(waTarget, key));
                    }}
                    className={`rounded-none px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      waTemplate === key
                        ? "bg-[#5865F2] text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                {t("customMessage")}
              </label>
              <textarea
                rows={5}
                value={waMessage}
                onChange={(e) => setWaMessage(e.target.value)}
                className="w-full control-radius border border-slate-200 px-3 py-2 text-sm focus:border-[#5865F2] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setWaTarget(null)}>
                Close
              </Button>
              <Button
                variant="success"
                onClick={() => {
                  openWhatsAppShare(
                    waMessage,
                    waTarget.whatsappNumber || waTarget.phone
                  );
                  setWaTarget(null);
                }}
              >
                <MessageCircle className="h-4 w-4" />
                Send via WhatsApp
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function ContactsDirectory() {
  return (
    <TenantGate requiredPermission="view_contacts">
      {(session) => <ContactsDirectoryInner session={session} />}
    </TenantGate>
  );
}
