import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { VoterInput } from "@/domain/schemas";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function normalizeText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function calculateVoterCompleteness(voter: Partial<VoterInput>): number {
  const checkpoints: Array<boolean> = [
    Boolean(voter.voterName?.trim()),
    Boolean(voter.relativeName?.trim()),
    Boolean(voter.boothNumber?.trim()),
    Boolean(voter.village?.trim()),
    Boolean(voter.pollingStation?.trim()),
    Boolean(voter.epicId?.trim()),
    Boolean(voter.serialNumber?.trim()),
    Boolean(voter.houseNumber?.trim()),
    typeof voter.age === "number" && voter.age >= 18,
    Boolean(voter.mobileNumber?.trim()),
  ];
  const completed = checkpoints.filter(Boolean).length;
  return Math.round((completed / checkpoints.length) * 100);
}

export function formatTabularNumber(value: number): string {
  return new Intl.NumberFormat("en-IN").format(value);
}

const ALLOWED_MAPS_HOSTS = new Set([
  "maps.google.com",
  "maps.app.goo.gl",
  "maps.apple.com",
  "openstreetmap.org",
  "www.openstreetmap.org",
]);

/**
 * Builds a safe https:// Maps link strictly from an allowlisted Maps URL,
 * "lat,lng" coordinates, or a fallback polling-station address query.
 */
export function buildSafeMapsHref(
  mapsUrl?: string,
  fallbackQuery?: string
): string | null {
  const raw = mapsUrl?.trim();
  if (raw) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
      if (!/^https:\/\//i.test(raw)) {
        return null;
      }
      try {
        const parsed = new URL(raw);
        const host = parsed.hostname.toLowerCase();
        const isGoogleMapsPath =
          (host === "google.com" || host === "www.google.com") &&
          parsed.pathname.startsWith("/maps");
        const isGooGlMaps =
          host === "goo.gl" && parsed.pathname.startsWith("/maps");
        if (
          ALLOWED_MAPS_HOSTS.has(host) ||
          isGoogleMapsPath ||
          isGooGlMaps
        ) {
          return parsed.toString();
        }
      } catch {
        return null;
      }
      return null;
    }
    if (/^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(raw)) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(raw.replace(/\s+/g, ""))}`;
    }
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(raw)}`;
  }
  if (fallbackQuery?.trim()) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackQuery.trim())}`;
  }
  return null;
}

export function buildPhoneDigitsForWhatsApp(mobile?: string): string | null {
  if (!mobile) return null;
  const digits = mobile.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}
