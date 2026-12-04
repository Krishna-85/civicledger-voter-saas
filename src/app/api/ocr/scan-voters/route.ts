import { NextResponse, type NextRequest } from "next/server";

export const maxDuration = 60;
import { z } from "zod";
import { getVerifiedServerSession } from "@/lib/auth/server-session";
import { canEditVoters, hasWorkerPermission } from "@/lib/auth/rbac";
import {
  GEMINI_VOTER_ROLL_PROMPT,
  visionRollResponseSchema,
  type VisionRollResponse,
} from "@/lib/import-export/vision-ocr";

const ocrRateWindowMs = 60_000;
const ocrMaxRequestsPerWindow = 25;
const ocrUserRequests = new Map<string, number[]>();

function isOcrRateLimited(userId: string): boolean {
  const now = Date.now();
  const recent = (ocrUserRequests.get(userId) ?? []).filter(
    (ts) => now - ts < ocrRateWindowMs
  );
  if (recent.length >= ocrMaxRequestsPerWindow) {
    ocrUserRequests.set(userId, recent);
    return true;
  }
  recent.push(now);
  ocrUserRequests.set(userId, recent);
  return false;
}

const imageItemSchema = z.object({
  imageBase64: z.string().min(32).max(12_000_000),
  mimeType: z
    .enum(["image/jpeg", "image/png", "image/webp"])
    .default("image/png"),
});

const scanRequestSchema = z.object({
  imageBase64: z.string().min(32).max(12_000_000).optional(),
  mimeType: z
    .enum(["image/jpeg", "image/png", "image/webp"])
    .default("image/jpeg"),
  images: z.array(imageItemSchema).min(1).max(4).optional(),
  apiKey: z.string().trim().max(256).optional(),
});

const GEMINI_VISION_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
  "gemini-flash-latest",
];

async function extractSingleImageWithGemini(
  imageBase64: string,
  mimeType: string,
  apiKey: string
): Promise<VisionRollResponse> {
  const cleanBase64 = imageBase64.replace(
    /^data:image\/[a-zA-Z0-9+.-]+;base64,/,
    ""
  );

  let lastError = "AI Vision extraction failed.";

  for (const model of GEMINI_VISION_MODELS) {
    const apiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(50_000),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: GEMINI_VOTER_ROLL_PROMPT },
                {
                  inlineData: {
                    mimeType,
                    data: cleanBase64,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            responseMimeType: "application/json",
            mediaResolution: "MEDIA_RESOLUTION_HIGH",
          },
        }),
      }
    );

    if (apiRes.status === 404 || apiRes.status === 503 || apiRes.status === 429) {
      const errText = await apiRes.text().catch(() => "");
      lastError = `${model} (${apiRes.status}): ${errText.slice(0, 160)}`;
      continue;
    }

    if (!apiRes.ok) {
      const errText = await apiRes.text().catch(() => "");
      throw new Error(
        `Gemini Vision request failed (${apiRes.status}): ${errText.slice(0, 200)}`
      );
    }

    const json = (await apiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const modelText =
      json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
    if (!modelText) {
      lastError = `${model} returned empty output.`;
      continue;
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(modelText);
    } catch {
      const fenced = modelText.match(/\{[\s\S]*\}/);
      if (!fenced) {
        lastError = `${model} output was not valid JSON.`;
        continue;
      }
      rawJson = JSON.parse(fenced[0]);
    }

    const validated = visionRollResponseSchema.safeParse(rawJson);
    if (!validated.success) {
      lastError = `${model} response failed validation.`;
      continue;
    }

    return validated.data;
  }

  throw new Error(lastError);
}

export async function GET(request: NextRequest) {
  const session = await getVerifiedServerSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
}

export async function POST(request: NextRequest) {
  const session = await getVerifiedServerSession(request);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (
    !canEditVoters(session.role) ||
    !hasWorkerPermission(session, "edit_voters") ||
    (session.role !== "super_admin" && session.subscriptionStatus !== "active")
  ) {
    return NextResponse.json(
      { error: "Role or subscription not permitted to scan voters." },
      { status: 403 }
    );
  }
  if (isOcrRateLimited(session.userId)) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait a minute before scanning more pages." },
      { status: 429 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsedBody = scanRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Invalid image payload or unsupported format." },
      { status: 400 }
    );
  }

  const targetImages = parsedBody.data.images?.length
    ? parsedBody.data.images
    : parsedBody.data.imageBase64
      ? [
          {
            imageBase64: parsedBody.data.imageBase64,
            mimeType: parsedBody.data.mimeType,
          },
        ]
      : [];

  if (targetImages.length === 0) {
    return NextResponse.json(
      { error: "No image provided for scanning." },
      { status: 400 }
    );
  }

  const resolvedKey =
    process.env.GEMINI_API_KEY?.trim() || parsedBody.data.apiKey?.trim();
  if (!resolvedKey) {
    return NextResponse.json(
      {
        needsApiKey: true,
        error:
          "AI Vision scanning requires a Gemini API key (set GEMINI_API_KEY in .env.local or paste your key in the scanner).",
      },
      { status: 400 }
    );
  }

  try {
    const results = await Promise.all(
      targetImages.map((img) =>
        extractSingleImageWithGemini(img.imageBase64, img.mimeType, resolvedKey)
      )
    );

    const mergedMeta = {
      partNumber: "",
      village: "",
      constituency: "",
      boothNumber: "",
    };
    const seenKeys = new Set<string>();
    const mergedVoters: VisionRollResponse["voters"] = [];

    for (const res of results) {
      if (res.pageMeta) {
        if (!mergedMeta.partNumber && res.pageMeta.partNumber) {
          mergedMeta.partNumber = String(res.pageMeta.partNumber);
        }
        if (!mergedMeta.village && res.pageMeta.village) {
          mergedMeta.village = res.pageMeta.village;
        }
        if (!mergedMeta.constituency && res.pageMeta.constituency) {
          mergedMeta.constituency = res.pageMeta.constituency;
        }
        if (!mergedMeta.boothNumber && res.pageMeta.boothNumber) {
          mergedMeta.boothNumber = String(res.pageMeta.boothNumber);
        }
      }
      for (const v of res.voters) {
        const dedupKey = v.epicId?.trim()
          ? v.epicId.trim().toUpperCase()
          : `${v.serialNumber ?? ""}:${v.voterName.trim().toLowerCase()}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        mergedVoters.push(v);
      }
    }

    mergedVoters.sort((a, b) =>
      String(a.serialNumber ?? "").localeCompare(
        String(b.serialNumber ?? ""),
        undefined,
        { numeric: true }
      )
    );

    return NextResponse.json({
      pageMeta: mergedMeta,
      voters: mergedVoters,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "AI Vision scan failed unexpectedly.",
      },
      { status: 502 }
    );
  }
}
