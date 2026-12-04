"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Camera,
  CheckCircle2,
  Columns3,
  FileText,
  ImageUp,
  KeyRound,
  RefreshCw,
  RotateCw,
  ScanLine,
  Sparkles,
  SwitchCamera,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import type {
  RelationType,
  SessionPayload,
  VoterGender,
  VoterListRecord,
} from "@/domain/types";
import type { VoterInput } from "@/domain/schemas";
import {
  prepareScanImagesFromSource,
  reconstructStructuredTextFromWordBoxes,
  type OcrWordBox,
  type ScanLayoutMode,
  type ScanPreprocessMode,
} from "@/lib/import-export/image-preprocess";
import {
  draftsToVoterInputs,
  parseVoterRollOcrText,
  type ScannedVoterDraft,
} from "@/lib/import-export/ocr-voter-parser";
import {
  visionResponseToDrafts,
  visionRollResponseSchema,
} from "@/lib/import-export/vision-ocr";
import {
  auditRepository,
  boothRepository,
  settingsRepository,
  voterRepository,
} from "@/repositories";
import { useToast } from "@/components/providers/AppProviders";
import {
  Badge,
  Button,
  Card,
  ShimmerProgress,
} from "@/components/ui/primitives";

export function VoterListScannerModal({
  open,
  session,
  initialBooth = "",
  initialListId = "",
  onClose,
  onImported,
}: {
  open: boolean;
  session: SessionPayload & { tenantId: string };
  initialBooth?: string;
  initialListId?: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const t = useTranslations("scanner");
  const { pushToast } = useToast();

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    "environment"
  );
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [rawSourceUrl, setRawSourceUrl] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [columnImages, setColumnImages] = useState<string[]>([]);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [preprocessMode, setPreprocessMode] =
    useState<ScanPreprocessMode>("adaptive_bw");
  const [layoutMode, setLayoutMode] =
    useState<ScanLayoutMode>("three_columns_eci");

  const [ocrLang, setOcrLang] = useState<"eng" | "eng+hin">("eng");
  const [scanEngine, setScanEngine] = useState<"ai_vision" | "offline_ocr">(
    "offline_ocr"
  );
  const [serverAiConfigured, setServerAiConfigured] = useState(false);
  const [userGeminiKey, setUserGeminiKey] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanStatusText, setScanStatusText] = useState("");

  const [rawText, setRawText] = useState("");
  const [drafts, setDrafts] = useState<ScannedVoterDraft[]>([]);
  const [lists, setLists] = useState<VoterListRecord[]>([]);
  const [targetListId, setTargetListId] = useState(initialListId);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [saving, setSaving] = useState(false);

  // Page defaults applied to all scanned voters
  const [boothNumber, setBoothNumber] = useState(initialBooth);
  const [partNumber, setPartNumber] = useState("");
  const [village, setVillage] = useState("");
  const [pollingStation, setPollingStation] = useState("");
  const [stateName, setStateName] = useState("Uttar Pradesh");
  const [districtName, setDistrictName] = useState("Lucknow");
  const [constituencyName, setConstituencyName] = useState("Constituency");

  const releaseCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    releaseCameraStream();
    setCameraActive(false);
  }, [releaseCameraStream]);

  const handleClose = useCallback(() => {
    stopCamera();
    onClose();
  }, [onClose, stopCamera]);

  useEffect(() => {
    if (!open) {
      releaseCameraStream();
      return;
    }
    let active = true;
    Promise.all([
      settingsRepository.getTenantSettings(session.tenantId),
      boothRepository.listVoterLists(session.tenantId),
      fetch("/api/ocr/scan-voters")
        .then((r) => (r.ok ? r.json() : { aiConfigured: false }))
        .catch(() => ({ aiConfigured: false })),
    ])
      .then(([settings, voterLists, ocrMeta]) => {
        if (!active) return;
        if (settings.defaultState) setStateName(settings.defaultState);
        if (settings.defaultDistrict) setDistrictName(settings.defaultDistrict);
        if (settings.defaultConstituency) {
          setConstituencyName(settings.defaultConstituency);
        }
        setLists(voterLists);
        if (initialListId) setTargetListId(initialListId);
        if (initialBooth) setBoothNumber(initialBooth);
        const savedKey =
          typeof window !== "undefined"
            ? window.localStorage.getItem("civicledger_gemini_key") ?? ""
            : "";
        if (savedKey) setUserGeminiKey(savedKey);
        const aiReady = Boolean(
          (ocrMeta as { aiConfigured?: boolean }).aiConfigured || savedKey
        );
        setServerAiConfigured(
          Boolean((ocrMeta as { aiConfigured?: boolean }).aiConfigured)
        );
        if (aiReady) setScanEngine("ai_vision");
      })
      .catch(() => undefined);
    return () => {
      active = false;
      releaseCameraStream();
    };
  }, [open, session.tenantId, initialBooth, initialListId, releaseCameraStream]);

  // Re-generate enhanced preview & column slices whenever rotation/layout/preprocess changes
  useEffect(() => {
    if (!rawSourceUrl) return;
    let active = true;
    prepareScanImagesFromSource(rawSourceUrl, {
      rotationDeg,
      preprocessMode,
      layoutMode,
    })
      .then((res) => {
        if (!active) return;
        setPreviewDataUrl(res.previewDataUrl);
        setColumnImages(res.columnImages);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [rawSourceUrl, rotationDeg, preprocessMode, layoutMode]);

  async function startCamera(mode: "environment" | "user" = facingMode) {
    setCameraError(null);
    stopCamera();
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        "Live camera stream is unavailable on this browser. Use Upload / Take Photo below."
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
      }, 30);
    } catch (error) {
      setCameraError(
        error instanceof Error
          ? `${error.message}. Use Upload / Take Photo instead.`
          : "Camera permission denied. Use Upload / Take Photo instead."
      );
    }
  }

  function handleFlipCamera() {
    const next = facingMode === "environment" ? "user" : "environment";
    setFacingMode(next);
    if (cameraActive) {
      startCamera(next).catch(() => undefined);
    }
  }

  function captureVideoFrame() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setRotationDeg(0);
    setRawSourceUrl(canvas.toDataURL("image/png"));
    stopCamera();
  }

  function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      setRotationDeg(0);
      setRawSourceUrl(String(reader.result));
    };
    reader.readAsDataURL(file);
  }

  async function runAiVisionExtraction() {
    if (!rawSourceUrl) return;
    setScanning(true);
    setScanProgress(20);
    setScanStatusText("Preparing high-resolution columns for AI Vision...");
    try {
      const prepared = await prepareScanImagesFromSource(rawSourceUrl, {
        rotationDeg,
        preprocessMode: "original",
        layoutMode,
        outputMimeType: "image/jpeg",
      });

      const payloadImages = (
        prepared.columnImages.length > 0
          ? prepared.columnImages
          : [prepared.previewDataUrl]
      ).map((dataUrl) => {
        const mimeMatch = dataUrl.match(
          /^data:(image\/[a-zA-Z0-9+.-]+);base64,/
        );
        const mimeType =
          mimeMatch?.[1] === "image/png" || mimeMatch?.[1] === "image/webp"
            ? mimeMatch[1]
            : "image/jpeg";
        return { imageBase64: dataUrl, mimeType };
      });

      if (userGeminiKey.trim() && typeof window !== "undefined") {
        window.localStorage.setItem(
          "civicledger_gemini_key",
          userGeminiKey.trim()
        );
      }

      setScanProgress(55);
      setScanStatusText(
        payloadImages.length > 1
          ? `AI Vision reading ${payloadImages.length} columns in parallel...`
          : "AI Vision reading voter list..."
      );
      const res = await fetch("/api/ocr/scan-voters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          images: payloadImages,
          apiKey: userGeminiKey.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        needsApiKey?: boolean;
      };
      if (!res.ok) {
        throw new Error(json.error ?? "AI Vision scan failed.");
      }

      const validated = visionRollResponseSchema.parse(json);
      const nextDrafts = visionResponseToDrafts(validated);
      setDrafts(nextDrafts);

      const meta = validated.pageMeta;
      if (meta?.partNumber && !partNumber) {
        setPartNumber(String(meta.partNumber));
      }
      if (meta?.village && !village) {
        setVillage(meta.village);
      }
      if (meta?.constituency) {
        setConstituencyName(meta.constituency);
      }
      if (meta?.boothNumber && !boothNumber) {
        setBoothNumber(String(meta.boothNumber));
      }

      setRawText(
        nextDrafts
          .map(
            (d) =>
              `${d.serialNumber || "-"} | ${d.voterName} | ${d.relationType}: ${d.relativeName} | ${d.epicId || "—"} | ${d.age ?? "—"} | ${d.gender} | H#${d.houseNumber || "—"}`
          )
          .join("\n")
      );
      setScanProgress(100);
      setScanStatusText("AI Vision scan complete");
      pushToast({
        title: `AI Extracted ${nextDrafts.length} Voter(s)`,
        description:
          meta?.village || meta?.partNumber
            ? `Auto-detected Part ${meta?.partNumber || "—"} · ${meta?.village || ""}`
            : "Verify details below and save.",
        variant: "success",
      });
    } catch (error) {
      pushToast({
        title: "AI Vision Scan Notice",
        description:
          error instanceof Error
            ? error.message
            : "AI Vision could not process image.",
        variant: "error",
      });
    } finally {
      setScanning(false);
    }
  }

  async function runOcrExtraction() {
    const imagesToScan =
      columnImages.length > 0
        ? columnImages
        : previewDataUrl
          ? [previewDataUrl]
          : [];
    if (imagesToScan.length === 0) return;

    setScanning(true);
    setScanProgress(5);
    setScanStatusText("Loading OCR model...");
    try {
      const { createWorker, PSM } = await import("tesseract.js");
      const worker = await createWorker(ocrLang, 1, {
        logger: (m) => {
          if (typeof m.progress === "number") {
            setScanProgress((prev) =>
              Math.max(prev, Math.min(95, Math.round(m.progress * 90)))
            );
          }
        },
      });

      const targetPsm =
        layoutMode === "auto_single" ? PSM.AUTO : PSM.SINGLE_COLUMN;
      await worker.setParameters({
        tessedit_pageseg_mode: targetPsm,
        preserve_interword_spaces: "1",
        user_defined_dpi: "300",
      });

      const columnTexts: string[] = [];
      for (let i = 0; i < imagesToScan.length; i += 1) {
        setScanStatusText(
          imagesToScan.length > 1
            ? `Scanning Column ${i + 1} of ${imagesToScan.length}...`
            : "Reading voter list text..."
        );
        setScanProgress(Math.round(((i + 0.5) / imagesToScan.length) * 100));

        const result = await worker.recognize(
          imagesToScan[i]!,
          {},
          { text: true, blocks: true }
        );

        const words: OcrWordBox[] = [];
        for (const block of result.data.blocks ?? []) {
          for (const para of block.paragraphs ?? []) {
            for (const line of para.lines ?? []) {
              for (const w of line.words ?? []) {
                if (w.text && w.bbox) {
                  words.push({ text: w.text, bbox: w.bbox });
                }
              }
            }
          }
        }

        const structured =
          words.length > 0
            ? reconstructStructuredTextFromWordBoxes(
                words,
                layoutMode === "auto_single"
              )
            : (result.data.text ?? "");
        if (structured.trim()) {
          columnTexts.push(structured.trim());
        }
      }

      await worker.terminate();

      const extracted = columnTexts.join("\n\n");
      setRawText(extracted);
      const parsed = parseVoterRollOcrText(extracted);
      setDrafts(parsed);
      setScanProgress(100);
      setScanStatusText("Scan complete");

      if (parsed.length === 0) {
        pushToast({
          title: "No Structured Voters Detected",
          description:
            "Try switching Layout (3-Col / 2-Col / 1-Col), rotating, or editing the extracted text below.",
          variant: "error",
        });
      } else {
        pushToast({
          title: `Extracted ${parsed.length} Voter(s)`,
          description:
            "Review extracted fields & set Booth / Village before saving.",
          variant: "success",
        });
      }
    } catch (error) {
      pushToast({
        title: "OCR Scan Failed",
        description:
          error instanceof Error
            ? error.message
            : "Could not scan image. Check network for first-time OCR model load or paste text manually.",
        variant: "error",
      });
    } finally {
      setScanning(false);
    }
  }

  function handleReparseText() {
    const parsed = parseVoterRollOcrText(rawText);
    setDrafts(parsed);
    pushToast({
      title: `Parsed ${parsed.length} Row(s)`,
      variant: parsed.length > 0 ? "success" : "error",
    });
  }

  function updateDraft(tempId: string, patch: Partial<ScannedVoterDraft>) {
    setDrafts((prev) =>
      prev.map((d) => (d.tempId === tempId ? { ...d, ...patch } : d))
    );
  }

  function removeDraft(tempId: string) {
    setDrafts((prev) => prev.filter((d) => d.tempId !== tempId));
  }

  async function handleSaveScannedVoters() {
    if (!boothNumber.trim() || !village.trim()) {
      pushToast({
        title: "Booth # & Village Required",
        description:
          "Enter Booth Number and Village/Ward before saving scanned voters.",
        variant: "error",
      });
      return;
    }

    const mapped = draftsToVoterInputs(drafts, {
      state: stateName,
      district: districtName,
      constituency: constituencyName,
      pollingStation: pollingStation.trim() || `Station ${boothNumber.trim()}`,
      boothNumber: boothNumber.trim(),
      partNumber: partNumber.trim(),
      village: village.trim(),
    });

    const validInputs = mapped
      .map((m) => m.input)
      .filter((x): x is VoterInput => Boolean(x));

    if (validInputs.length === 0) {
      pushToast({
        title: "No Valid Selected Voters",
        description: "Select at least one valid row to save.",
        variant: "error",
      });
      return;
    }

    setSaving(true);
    try {
      const toInsert: VoterInput[] = [];
      let skippedCount = mapped.length - validInputs.length;

      for (const item of validInputs) {
        const dups = await voterRepository.findPotentialDuplicates(
          session.tenantId,
          {
            epicId: item.epicId,
            voterName: item.voterName,
            relativeName: item.relativeName,
            boothNumber: item.boothNumber,
            serialNumber: item.serialNumber,
          }
        );
        if (dups.length > 0) {
          if (skipDuplicates) {
            skippedCount += 1;
            continue;
          }
          toInsert.push({ ...item, status: "flagged_duplicate" });
          continue;
        }
        toInsert.push(item);
      }

      const { inserted, skipped } = await voterRepository.bulkCreate(
        session.tenantId,
        toInsert
      );
      skippedCount += skipped;

      if (targetListId && inserted.length > 0) {
        const list = lists.find((l) => l.id === targetListId);
        if (list) {
          const mergedIds = Array.from(
            new Set([...list.voterIds, ...inserted.map((v) => v.id)])
          );
          await boothRepository.updateVoterListMembers(
            session.tenantId,
            list.id,
            mergedIds
          );
        }
      }

      await auditRepository.record({
        tenantId: session.tenantId,
        actorUserId: session.userId,
        actorEmail: session.email,
        actorRole: session.role,
        action: "voter.camera_scanned",
        entityType: "voter",
        entityId: inserted[0]?.id ?? boothNumber,
        summary: `Added ${inserted.length} voters via Camera OCR scan (Booth ${boothNumber}, ${skippedCount} skipped)`,
      });

      pushToast({
        title: `Added ${inserted.length} Scanned Voter(s)`,
        description:
          skippedCount > 0
            ? `${skippedCount} duplicate/invalid skipped.`
            : undefined,
        variant: "success",
      });
      onImported();
      onClose();
    } catch (error) {
      pushToast({
        title: "Save Failed",
        description:
          error instanceof Error
            ? error.message
            : "Could not save scanned voters.",
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const selectedCount = drafts.filter((d) => d.selected).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div
        className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs"
        onClick={handleClose}
      />
      <Card className="relative z-10 flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden p-0">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-none bg-[#5865F2]/10 text-[#5865F2]">
              <ScanLine className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                {t("title")}
              </h2>
              <p className="text-xs text-slate-500">{t("subtitle")}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close scanner"
            className="rounded-none p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-none border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  1. Camera / Photo &amp; Layout
                </span>
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                  <Columns3 className="h-3.5 w-3.5 text-[#5865F2]" />
                  <span>Page Layout:</span>
                  <select
                    value={layoutMode}
                    aria-label="Page Layout Mode"
                    onChange={(e) =>
                      setLayoutMode(e.target.value as ScanLayoutMode)
                    }
                    className="control-radius border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
                  >
                    <option value="three_columns_eci">3-Col ECI Roll</option>
                    <option value="two_columns">2-Col Sheet</option>
                    <option value="auto_single">1-Col List / Table</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {!cameraActive ? (
                  <Button size="sm" onClick={() => startCamera()}>
                    <Camera className="h-4 w-4" />
                    {t("startCamera")}
                  </Button>
                ) : (
                  <>
                    <Button
                      size="sm"
                      variant="success"
                      onClick={captureVideoFrame}
                    >
                      <Camera className="h-4 w-4" />
                      {t("capturePhoto")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleFlipCamera}
                    >
                      <SwitchCamera className="h-4 w-4" />
                      {t("switchCamera")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={stopCamera}>
                      {t("stopCamera")}
                    </Button>
                  </>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleImageUpload}
                  className="hidden"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageUp className="h-4 w-4" />
                  {t("uploadPhoto")}
                </Button>

                {rawSourceUrl && !cameraActive && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setRotationDeg(
                        (prev) => ((prev + 90) % 360) as 0 | 90 | 180 | 270
                      )
                    }
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Rotate ({rotationDeg}°)
                  </Button>
                )}
              </div>

              {cameraError && (
                <p className="rounded-none border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {cameraError}
                </p>
              )}

              {cameraActive && (
                <div className="relative overflow-hidden rounded-none border-2 border-[#5865F2] bg-black">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className="w-full max-h-72 object-contain"
                  />
                  <div className="pointer-events-none absolute inset-4 rounded-none border-2 border-dashed border-white/70" />
                </div>
              )}

              {previewDataUrl && !cameraActive && (
                <div className="space-y-2.5">
                  <div className="relative overflow-hidden rounded-none border border-slate-200 bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewDataUrl}
                      alt="Processed voter list preview"
                      className="w-full max-h-64 object-contain"
                    />
                    {layoutMode === "three_columns_eci" && (
                      <div className="pointer-events-none absolute inset-0 grid grid-cols-3">
                        <div className="border-r-2 border-dashed border-[#5865F2]/60" />
                        <div className="border-r-2 border-dashed border-[#5865F2]/60" />
                        <div />
                      </div>
                    )}
                    {layoutMode === "two_columns" && (
                      <div className="pointer-events-none absolute inset-0 grid grid-cols-2">
                        <div className="border-r-2 border-dashed border-[#5865F2]/60" />
                        <div />
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 rounded-none border border-slate-200 bg-white p-1.5">
                      <button
                        type="button"
                        onClick={() => setScanEngine("ai_vision")}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-none px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          scanEngine === "ai_vision"
                            ? "bg-[#5865F2] text-white"
                            : "text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        <Wand2 className="h-3.5 w-3.5" />
                        AI Vision (100% Roll)
                      </button>
                      <button
                        type="button"
                        onClick={() => setScanEngine("offline_ocr")}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-none px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          scanEngine === "offline_ocr"
                            ? "bg-[#5865F2] text-white"
                            : "text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Offline OCR
                      </button>
                    </div>

                    {scanEngine === "ai_vision" && !serverAiConfigured && (
                      <div className="rounded-none border border-indigo-200 bg-indigo-50/70 p-2.5 space-y-1.5">
                        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-900">
                          <KeyRound className="h-3.5 w-3.5 text-[#5865F2]" />
                          Free Gemini API Key (recommended for full 30-card Hindi/English pages)
                        </label>
                        <input
                          type="password"
                          value={userGeminiKey}
                          onChange={(e) => setUserGeminiKey(e.target.value)}
                          placeholder="Paste Gemini API key (AIza...) or set GEMINI_API_KEY in .env.local"
                          className="w-full control-radius border border-indigo-200 bg-white px-2.5 py-1.5 text-xs focus:border-[#5865F2] focus:outline-none"
                        />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={preprocessMode}
                          aria-label="Image Enhancement Mode"
                          onChange={(e) =>
                            setPreprocessMode(
                              e.target.value as ScanPreprocessMode
                            )
                          }
                          className="control-radius border border-slate-200 bg-white px-2 py-1 text-xs"
                        >
                          <option value="adaptive_bw">
                            Sharp B&amp;W (Best for Print)
                          </option>
                          <option value="sharp_gray">High-Contrast Gray</option>
                          <option value="original">Original Photo</option>
                        </select>
                        {scanEngine === "offline_ocr" && (
                          <select
                            value={ocrLang}
                            aria-label={t("ocrLang")}
                            onChange={(e) =>
                              setOcrLang(e.target.value as "eng" | "eng+hin")
                            }
                            className="control-radius border border-slate-200 bg-white px-2 py-1 text-xs"
                          >
                            <option value="eng">English (Fast)</option>
                            <option value="eng+hin">English + Hindi</option>
                          </select>
                        )}
                      </div>
                      <Button
                        size="sm"
                        onClick={() => {
                          if (scanEngine === "ai_vision") {
                            runAiVisionExtraction().catch(() => undefined);
                          } else {
                            runOcrExtraction().catch(() => undefined);
                          }
                        }}
                        disabled={scanning}
                      >
                        {scanEngine === "ai_vision" ? (
                          <Wand2 className="h-4 w-4" />
                        ) : (
                          <Sparkles className="h-4 w-4" />
                        )}
                        {scanning
                          ? "Scanning..."
                          : scanEngine === "ai_vision"
                            ? "AI Scan Page"
                            : t("runOcr")}
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {scanning && (
                <ShimmerProgress
                  value={scanProgress}
                  label={scanStatusText || "Scanning Voter List..."}
                />
              )}
            </div>

            {/* Raw / Paste Text Editor */}
            <div className="space-y-3 rounded-none border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[#5865F2]" />
                  {t("rawTextLabel")}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleReparseText}
                  disabled={!rawText.trim()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t("reparseText")}
                </Button>
              </div>
              <textarea
                rows={9}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={`Tip: For ECI PDF/Photo pages with 3 voter boxes per row, select "3-Col ECI Roll" so columns never mix!\n\nOr paste Voter List text directly:\n1. UP1234567\nName: Asha Devi\nHusband's Name: Ramesh Kumar\nHouse No: 14A\nAge: 34 Gender: Female`}
                className="w-full control-radius border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs font-mono focus:border-[#5865F2] focus:outline-none"
              />
              <p className="text-[11px] text-slate-500">
                Uses adaptive shadow-removal + column splitting + table row reconstruction. Edit any text above and click <strong>{t("reparseText")}</strong>.
              </p>
            </div>
          </div>

          {/* Step 2: Shared Booth / Village Defaults */}
          <div className="rounded-none border border-slate-200 bg-slate-50/60 p-4 space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
              2. Booth &amp; Area Defaults for This Scanned Page
            </span>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Booth Number *
                </label>
                <input
                  type="text"
                  value={boothNumber}
                  onChange={(e) => setBoothNumber(e.target.value)}
                  placeholder="e.g. 101"
                  className="mt-1 w-full control-radius border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Part Number
                </label>
                <input
                  type="text"
                  value={partNumber}
                  onChange={(e) => setPartNumber(e.target.value)}
                  placeholder="e.g. 12"
                  className="mt-1 w-full control-radius border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Village / Ward *
                </label>
                <input
                  type="text"
                  value={village}
                  onChange={(e) => setVillage(e.target.value)}
                  placeholder="e.g. Alambagh"
                  className="mt-1 w-full control-radius border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Polling Station
                </label>
                <input
                  type="text"
                  value={pollingStation}
                  onChange={(e) => setPollingStation(e.target.value)}
                  placeholder="Govt Primary School"
                  className="mt-1 w-full control-radius border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">
                  Link to Voter List (Optional)
                </label>
                <select
                  value={targetListId}
                  onChange={(e) => setTargetListId(e.target.value)}
                  className="mt-1 w-full control-radius border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">None (Database Only)</option>
                  {lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Step 3: Editable Parsed Voter Rows */}
          {drafts.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    3. Review &amp; Edit Scanned Voters
                  </span>
                  <Badge tone="brand">{selectedCount} selected</Badge>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(e) => setSkipDuplicates(e.target.checked)}
                  />
                  Skip duplicate EPIC / Name+Booth matches
                </label>
              </div>

              <div className="max-h-72 overflow-auto rounded-none border border-slate-200 bg-white">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="p-2">Add</th>
                      <th className="p-2">S.No</th>
                      <th className="p-2">Voter Name *</th>
                      <th className="p-2">EPIC ID</th>
                      <th className="p-2">Relation</th>
                      <th className="p-2">Relative Name</th>
                      <th className="p-2">Age</th>
                      <th className="p-2">Gender</th>
                      <th className="p-2">House #</th>
                      <th className="p-2">Mobile</th>
                      <th className="p-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drafts.map((d) => (
                      <tr key={d.tempId} className="hover:bg-slate-50/70">
                        <td className="p-2">
                          <input
                            type="checkbox"
                            checked={d.selected}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                selected: e.target.checked,
                              })
                            }
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={d.serialNumber}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                serialNumber: e.target.value,
                              })
                            }
                            className="w-12 rounded border border-slate-200 px-1.5 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={d.voterName}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                voterName: e.target.value,
                              })
                            }
                            className="w-32 rounded border border-slate-200 px-1.5 py-1 text-xs font-semibold"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={d.epicId}
                            onChange={(e) =>
                              updateDraft(d.tempId, { epicId: e.target.value })
                            }
                            className="w-28 rounded border border-slate-200 px-1.5 py-1 text-xs font-mono uppercase"
                          />
                        </td>
                        <td className="p-1.5">
                          <select
                            value={d.relationType}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                relationType: e.target.value as RelationType,
                              })
                            }
                            className="rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                          >
                            <option value="father">Father</option>
                            <option value="spouse">Spouse</option>
                            <option value="mother">Mother</option>
                            <option value="guardian">Guardian</option>
                            <option value="other">Other</option>
                          </select>
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={d.relativeName}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                relativeName: e.target.value,
                              })
                            }
                            className="w-28 rounded border border-slate-200 px-1.5 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="number"
                            min={18}
                            max={120}
                            value={d.age ?? ""}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                age: e.target.value
                                  ? Number(e.target.value)
                                  : undefined,
                              })
                            }
                            className="w-14 rounded border border-slate-200 px-1.5 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <select
                            value={d.gender}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                gender: e.target.value as VoterGender,
                              })
                            }
                            className="rounded border border-slate-200 bg-white px-1.5 py-1 text-xs"
                          >
                            <option value="unspecified">Unspec</option>
                            <option value="male">Male</option>
                            <option value="female">Female</option>
                            <option value="other">Other</option>
                          </select>
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={d.houseNumber}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                houseNumber: e.target.value,
                              })
                            }
                            className="w-16 rounded border border-slate-200 px-1.5 py-1 text-xs"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={d.mobileNumber}
                            onChange={(e) =>
                              updateDraft(d.tempId, {
                                mobileNumber: e.target.value,
                              })
                            }
                            className="w-24 rounded border border-slate-200 px-1.5 py-1 text-xs font-mono"
                          />
                        </td>
                        <td className="p-1.5">
                          <button
                            type="button"
                            onClick={() => removeDraft(d.tempId)}
                            aria-label="Remove row"
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <p className="text-xs text-slate-500">
            Zero caste, religion, or political fields stored.
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={handleClose}>
              Cancel
            </Button>
            <Button
              variant="success"
              onClick={handleSaveScannedVoters}
              disabled={saving || selectedCount === 0}
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving
                ? "Saving..."
                : `${t("saveVoters")} (${selectedCount})`}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
