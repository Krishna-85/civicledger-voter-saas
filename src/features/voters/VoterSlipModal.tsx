"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  Copy,
  Download,
  MapPin,
  MessageCircle,
  Printer,
  Share2,
  Ticket,
  X,
} from "lucide-react";
import type { BoothRecord, VoterRecord } from "@/domain/types";
import {
  buildVoterSlipMessage,
  buildWhatsAppUrl,
  downloadVoterSlipPng,
} from "@/lib/export-share";
import { buildSafeMapsHref } from "@/lib/utils";
import { useToast } from "@/components/providers/AppProviders";
import { Badge, Button } from "@/components/ui/primitives";

export function buildVoterSlipText(
  voter: VoterRecord,
  organizationName: string,
  mapsHref: string | null
): string {
  const lines = [
    `*${organizationName} — Polling Booth Slip*`,
    `Voter: ${voter.voterName}`,
    `${voter.relationType.toUpperCase()}: ${voter.relativeName}`,
    `EPIC ID: ${voter.epicId || "—"}`,
    `Booth No: ${voter.boothNumber} | Part: ${voter.partNumber || "—"} | S.No: ${voter.serialNumber || "—"}`,
    `Polling Station: ${voter.pollingStation}`,
    `Village/Address: ${voter.houseNumber ? `H# ${voter.houseNumber}, ` : ""}${voter.village}`,
  ];
  if (mapsHref) {
    lines.push(`Directions: ${mapsHref}`);
  }
  return lines.join("\n");
}

export function VoterSlipModal({
  voter,
  booth,
  organizationName,
  onClose,
  onMarkSlipDelivered,
}: {
  voter: VoterRecord | null;
  booth?: BoothRecord | null;
  organizationName: string;
  onClose: () => void;
  onMarkSlipDelivered?: (voter: VoterRecord) => Promise<void>;
}) {
  const tVoters = useTranslations("voters");
  const { pushToast } = useToast();

  if (!voter) return null;

  const mapsHref = buildSafeMapsHref(
    booth?.mapsUrl,
    `${voter.pollingStation}, ${voter.village}, ${voter.district}`
  );
  const slipText = buildVoterSlipMessage(voter, organizationName, booth);
  const waHref = buildWhatsAppUrl(slipText, voter.mobileNumber);

  function markDeliveredInBackground() {
    if (
      voter &&
      onMarkSlipDelivered &&
      voter.outreachStatus !== "slip_delivered"
    ) {
      onMarkSlipDelivered(voter).catch(() => undefined);
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(slipText);
      pushToast({ title: "Slip copied to clipboard", variant: "success" });
    } catch {
      pushToast({ title: "Unable to copy", variant: "error" });
    }
  }

  async function handleNativeShare() {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `${voter!.voterName} — Booth ${voter!.boothNumber}`,
          text: slipText,
        });
        markDeliveredInBackground();
      } catch {
        // User cancelled share sheet
      }
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
      <div className="card-surface w-full max-w-md bg-white p-6 space-y-4">
        <div className="no-print flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-5 w-5 text-[#5865F2]" />
            <h2 className="text-base font-bold text-slate-900">
              Polling Booth Slip
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-none p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
            aria-label="Close slip"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-none border-2 border-dashed border-slate-300 bg-slate-50/40 p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#5865F2]">
                {organizationName}
              </p>
              <p className="text-sm font-bold text-slate-900">
                Polling Booth Information Slip
              </p>
            </div>
            <Badge tone="brand">Booth {voter.boothNumber}</Badge>
          </div>

          <dl className="grid grid-cols-2 gap-2.5">
            <div className="col-span-2">
              <dt className="text-slate-500">Elector Name</dt>
              <dd className="text-sm font-bold text-slate-900">
                {voter.voterName}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 capitalize">
                {voter.relationType} Name
              </dt>
              <dd className="font-semibold text-slate-800">
                {voter.relativeName}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">EPIC / Voter ID</dt>
              <dd className="tabular-nums-mono font-bold text-slate-900">
                {voter.epicId || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Part / Serial No.</dt>
              <dd className="tabular-nums-mono font-semibold text-slate-800">
                Part {voter.partNumber || "—"} · S.No{" "}
                {voter.serialNumber || "—"}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Age / Gender</dt>
              <dd className="tabular-nums-mono font-semibold text-slate-800 capitalize">
                {voter.age ?? "—"} / {voter.gender}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-slate-500">Polling Station</dt>
              <dd className="font-semibold text-slate-800 flex items-center justify-between gap-2">
                <span>{voter.pollingStation}</span>
                {mapsHref && (
                  <a
                    href={mapsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="no-print inline-flex items-center gap-1 text-[11px] font-semibold text-[#5865F2] hover:underline shrink-0"
                  >
                    <MapPin className="h-3 w-3" />
                    Maps
                  </a>
                )}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-slate-500">Village / Address</dt>
              <dd className="text-slate-700">
                {voter.houseNumber ? `H# ${voter.houseNumber}, ` : ""}
                {voter.village}
                {voter.address ? ` — ${voter.address}` : ""}
              </dd>
            </div>
          </dl>
        </div>

        <div className="no-print flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={markDeliveredInBackground}
              className="inline-flex h-9 items-center gap-1.5 control-radius bg-[#10B981] px-3 text-xs font-medium text-white hover:bg-[#059669]"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {tVoters("shareWhatsapp")}
            </a>
            <Button size="sm" variant="outline" onClick={handleCopy}>
              <Copy className="h-3.5 w-3.5" />
              {tVoters("copyText")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (
                  voter &&
                  downloadVoterSlipPng(voter, organizationName, booth)
                ) {
                  markDeliveredInBackground();
                  pushToast({
                    title: "Visual PNG Slip Downloaded",
                    description: "Attach directly inside WhatsApp chat.",
                    variant: "success",
                  });
                }
              }}
            >
              <Download className="h-3.5 w-3.5" />
              PNG Card
            </Button>
            {typeof navigator !== "undefined" && "share" in navigator && (
              <Button size="sm" variant="outline" onClick={handleNativeShare}>
                <Share2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            {tVoters("printSlip")}
          </Button>
        </div>
      </div>
    </div>
  );
}
