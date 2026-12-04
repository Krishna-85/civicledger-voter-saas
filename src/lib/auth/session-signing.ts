import type { SessionPayload } from "@/domain/types";

let ephemeralRuntimeSecret: string | null = null;

function getSigningSecret(): string {
  const configured = process.env.AUTH_SESSION_SECRET;
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PUBLIC_DATA_PROVIDER === "firebase"
  ) {
    throw new Error(
      "AUTH_SESSION_SECRET (min 16 chars) is required in Firebase production mode."
    );
  }
  if (!ephemeralRuntimeSecret) {
    ephemeralRuntimeSecret =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `${crypto.randomUUID()}-${crypto.randomUUID()}`
        : `${Math.random().toString(36).slice(2)}-${Date.now()}`;
  }
  return ephemeralRuntimeSecret;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(getSigningSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  const enc = new TextEncoder();
  const bodyB64 = toBase64Url(enc.encode(JSON.stringify(payload)));
  const key = await importHmacKey();
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(bodyB64));
  const sigB64 = toBase64Url(new Uint8Array(sig));
  return `${bodyB64}.${sigB64}`;
}

export async function verifySessionToken(
  token: string | undefined
): Promise<SessionPayload | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [bodyB64, sigB64] = parts;
  if (!bodyB64 || !sigB64) return null;

  try {
    const enc = new TextEncoder();
    const key = await importHmacKey();
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes as BufferSource,
      enc.encode(bodyB64)
    );
    if (!valid) return null;

    const json = new TextDecoder().decode(fromBase64Url(bodyB64));
    const parsed = JSON.parse(json) as Partial<SessionPayload>;
    if (
      !parsed ||
      typeof parsed.userId !== "string" ||
      typeof parsed.role !== "string" ||
      typeof parsed.expiresAt !== "string"
    ) {
      return null;
    }
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}
