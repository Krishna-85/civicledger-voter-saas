export type ScanLayoutMode = "auto_single" | "two_columns" | "three_columns_eci";
export type ScanPreprocessMode = "adaptive_bw" | "sharp_gray" | "original";

export interface PreparedScanImages {
  previewDataUrl: string;
  columnImages: string[];
}

/**
 * Integral-image Bradley local adaptive thresholding.
 * Turns uneven phone shadows & dim printed paper into crisp black text on white.
 */
export function applyAdaptiveThreshold(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const total = width * height;
  const gray = new Uint8Array(total);
  const integral = new Uint32Array(total);

  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const idx = rowOffset + x;
      const p = idx * 4;
      const lum = Math.round(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]);
      gray[idx] = lum;
      rowSum += lum;
      integral[idx] = y === 0 ? rowSum : integral[idx - width] + rowSum;
    }
  }

  const radius = Math.max(12, Math.round(Math.min(width, height) / 48));
  const thresholdFactor = 0.87;

  for (let y = 0; y < height; y += 1) {
    const y1 = Math.max(0, y - radius);
    const y2 = Math.min(height - 1, y + radius);
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const x1 = Math.max(0, x - radius);
      const x2 = Math.min(width - 1, x + radius);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);

      let sum = integral[y2 * width + x2];
      if (y1 > 0) sum -= integral[(y1 - 1) * width + x2];
      if (x1 > 0) sum -= integral[y2 * width + (x1 - 1)];
      if (y1 > 0 && x1 > 0) sum += integral[(y1 - 1) * width + (x1 - 1)];

      const idx = rowOffset + x;
      const val = gray[idx] * count < sum * thresholdFactor ? 0 : 255;
      const p = idx * 4;
      d[p] = val;
      d[p + 1] = val;
      d[p + 2] = val;
      d[p + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

export function applySharpGrayscale(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  const contrast = 1.6;
  const factor = (259 * (contrast * 100 + 255)) / (255 * (259 - contrast * 100));
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = Math.max(0, Math.min(255, Math.round(factor * (lum - 128) + 128)));
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
  }
  ctx.putImageData(imgData, 0, 0);
}

/**
 * Rotates, upscales small text cleanly, applies preprocessing, and optionally
 * splits 2-column / 3-column ECI voter roll pages into separate vertical column
 * images so Tesseract never mixes adjacent voters across columns.
 */
export async function prepareScanImagesFromSource(
  sourceDataUrl: string,
  options: {
    rotationDeg: 0 | 90 | 180 | 270;
    preprocessMode: ScanPreprocessMode;
    layoutMode: ScanLayoutMode;
    outputMimeType?: "image/png" | "image/jpeg";
  }
): Promise<PreparedScanImages> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not load image for scanning."));
    el.src = sourceDataUrl;
  });

  const rotated = options.rotationDeg === 90 || options.rotationDeg === 270;
  const rawW = rotated ? img.height : img.width;
  const rawH = rotated ? img.width : img.height;

  // Target ~2400px on the long edge (or upscale small shots so Tesseract reads small roll print sharply)
  const longEdge = Math.max(rawW, rawH);
  const targetMin = 2000;
  const targetMax = 3200;
  let scale = 1;
  if (longEdge < targetMin) {
    scale = Math.min(2.5, targetMin / longEdge);
  } else if (longEdge > targetMax) {
    scale = targetMax / longEdge;
  }

  const w = Math.max(1, Math.round(rawW * scale));
  const h = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return { previewDataUrl: sourceDataUrl, columnImages: [sourceDataUrl] };
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((options.rotationDeg * Math.PI) / 180);
  const drawW = rotated ? h : w;
  const drawH = rotated ? w : h;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  if (options.preprocessMode === "adaptive_bw") {
    applyAdaptiveThreshold(ctx, w, h);
  } else if (options.preprocessMode === "sharp_gray") {
    applySharpGrayscale(ctx, w, h);
  }

  const outMime = options.outputMimeType ?? "image/png";
  const encodeCanvas = (c: HTMLCanvasElement) =>
    outMime === "image/jpeg" ? c.toDataURL("image/jpeg", 0.92) : c.toDataURL("image/png");

  const previewDataUrl = encodeCanvas(canvas);

  const colCount =
    options.layoutMode === "three_columns_eci"
      ? 3
      : options.layoutMode === "two_columns"
        ? 2
        : 1;

  if (colCount === 1) {
    return { previewDataUrl, columnImages: [previewDataUrl] };
  }

  // Detect bright white paper margins so dark camera backgrounds (carpet/table)
  // don't skew the 2-column / 3-column grid splits.
  let paperLeft = 0;
  let paperRight = w;
  const imgData = ctx.getImageData(0, 0, w, h).data;
  const sampleRows = 16;
  const colBrightCounts = new Uint16Array(w);
  for (let sy = 1; sy < sampleRows; sy += 1) {
    const y = Math.floor((sy * h) / (sampleRows + 1));
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) {
      const p = (rowOff + x) * 4;
      const lum = 0.299 * imgData[p] + 0.587 * imgData[p + 1] + 0.114 * imgData[p + 2];
      if (lum > 155) colBrightCounts[x] += 1;
    }
  }
  const minBrightHits = Math.floor(sampleRows * 0.45);
  for (let x = 0; x < Math.floor(w * 0.25); x += 1) {
    if (colBrightCounts[x] >= minBrightHits) {
      paperLeft = x;
      break;
    }
  }
  for (let x = w - 1; x > Math.floor(w * 0.75); x -= 1) {
    if (colBrightCounts[x] >= minBrightHits) {
      paperRight = x + 1;
      break;
    }
  }
  if (paperRight - paperLeft < w * 0.5) {
    paperLeft = 0;
    paperRight = w;
  }

  const columnImages: string[] = [];
  const activeW = paperRight - paperLeft;
  const overlapPx = Math.round(activeW * 0.025);
  const sliceBaseWidth = activeW / colCount;

  for (let i = 0; i < colCount; i += 1) {
    const sx = Math.max(
      0,
      Math.floor(paperLeft + i * sliceBaseWidth - (i > 0 ? overlapPx : 0))
    );
    const ex = Math.min(
      w,
      Math.ceil(
        paperLeft + (i + 1) * sliceBaseWidth + (i < colCount - 1 ? overlapPx : 0)
      )
    );
    const sw = Math.max(1, ex - sx);
    const colCanvas = document.createElement("canvas");
    const pad = 24;
    colCanvas.width = sw + pad * 2;
    colCanvas.height = h + pad * 2;
    const colCtx = colCanvas.getContext("2d");
    if (colCtx) {
      colCtx.fillStyle = "#ffffff";
      colCtx.fillRect(0, 0, colCanvas.width, colCanvas.height);
      colCtx.drawImage(canvas, sx, 0, sw, h, pad, pad, sw, h);
      columnImages.push(encodeCanvas(colCanvas));
    }
  }

  return { previewDataUrl, columnImages };
}

export interface OcrWordBox {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

/**
 * Reconstructs clean horizontal lines from Tesseract word bounding boxes,
 * inserting " | " whenever large column gaps exist (great for table lists!).
 */
export function reconstructStructuredTextFromWordBoxes(
  words: OcrWordBox[],
  preserveTableColumns: boolean
): string {
  const cleanWords = words
    .map((w) => ({ ...w, text: w.text.trim() }))
    .filter((w) => w.text.length > 0);
  if (cleanWords.length === 0) return "";

  const heights = cleanWords
    .map((w) => Math.max(6, w.bbox.y1 - w.bbox.y0))
    .sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] ?? 16;
  const yTolerance = Math.max(8, medianH * 0.65);

  const sorted = [...cleanWords].sort((a, b) => {
    const ya = (a.bbox.y0 + a.bbox.y1) / 2;
    const yb = (b.bbox.y0 + b.bbox.y1) / 2;
    if (Math.abs(ya - yb) <= yTolerance) {
      return a.bbox.x0 - b.bbox.x0;
    }
    return ya - yb;
  });

  const rows: OcrWordBox[][] = [];
  for (const w of sorted) {
    const wy = (w.bbox.y0 + w.bbox.y1) / 2;
    const lastRow = rows[rows.length - 1];
    if (!lastRow) {
      rows.push([w]);
      continue;
    }
    const rowY =
      lastRow.reduce((acc, item) => acc + (item.bbox.y0 + item.bbox.y1) / 2, 0) /
      lastRow.length;
    if (Math.abs(wy - rowY) <= yTolerance) {
      lastRow.push(w);
    } else {
      rows.push([w]);
    }
  }

  const colGapThreshold = medianH * 2.2;

  return rows
    .map((row) => {
      row.sort((a, b) => a.bbox.x0 - b.bbox.x0);
      let line = row[0]!.text;
      for (let i = 1; i < row.length; i += 1) {
        const prev = row[i - 1]!;
        const curr = row[i]!;
        const gap = curr.bbox.x0 - prev.bbox.x1;
        if (preserveTableColumns && gap >= colGapThreshold) {
          line += ` | ${curr.text}`;
        } else {
          line += ` ${curr.text}`;
        }
      }
      return line.trim();
    })
    .filter(Boolean)
    .join("\n");
}
