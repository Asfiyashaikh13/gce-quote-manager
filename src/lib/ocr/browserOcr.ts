"use client";

import { parseOcrText } from "./parseText";

export interface BrowserOcrResult {
  rawText: string;
  confidence: number;
  width: number;
  height: number;
  wasCropped: boolean;
}

export interface BrowserOcrProgress {
  stage: string;
  progress: number; // 0..100
}

let cachedWorkerPromise: Promise<import("tesseract.js").Worker> | null = null;
let activeProgressCb: ((p: BrowserOcrProgress) => void) | null = null;

function mapStatusToLabel(status: string): string {
  const s = (status || "").toLowerCase();
  if (s.includes("loading tesseract")) return "Loading OCR engine...";
  if (s.includes("initializing tesseract")) return "Initializing OCR engine...";
  if (s.includes("loading language")) return "Loading English text model...";
  if (s.includes("initializing api")) return "Preparing text recognition...";
  if (s.includes("recognizing")) return "Reading text, dimensions & prices...";
  return "Processing document image...";
}

async function getBrowserWorker(): Promise<import("tesseract.js").Worker> {
  if (!cachedWorkerPromise) {
    const { createWorker } = await import("tesseract.js");
    cachedWorkerPromise = createWorker("eng", 1, {
      langPath: "/tessdata",
      gzip: true,
      logger: (m) => {
        if (activeProgressCb && typeof m.progress === "number") {
          activeProgressCb({
            stage: mapStatusToLabel(m.status),
            progress: Math.min(99, Math.max(5, Math.round(m.progress * 100))),
          });
        }
      },
    }).catch((err) => {
      cachedWorkerPromise = null;
      throw err;
    });
  }
  return cachedWorkerPromise;
}

function loadImageFromFile(file: File | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not decode image file"));
    };
    img.src = url;
  });
}

function scoreOcrCandidate(text: string, confidence: number): number {
  const parsed = parseOcrText(text);
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean).length;
  // Reward actually reading the page (items/lines/fields), not just high confidence on 6 stray header words
  let score = confidence * 0.6;
  score += Math.min(parsed.items.length, 15) * 15;
  score += Math.min(lines, 40) * 1.2;
  score += Math.min(text.trim().length, 2000) * 0.02;
  if (parsed.customer.name.trim().length >= 3) score += 20;
  if (parsed.customer.phone.trim().length === 10) score += 10;
  if (parsed.totals.payable > 10) score += 15;
  if (parsed.totals.subtotal > 10) score += 10;
  return score;
}

/**
 * Pure client-side image preprocessor (no API key, no Python):
 * 1. Trims dark viewer UI borders (e.g. WhatsApp / Chrome PDF viewer).
 * 2. Upscales small documents gently to ~2200px width without over-blurring.
 * 3. Converts to clean grayscale (NO aggressive washout or Otsu binarization that hurts thin fonts).
 * 4. Adds a 24px white padding border so edge text and lines don't touch the canvas edge.
 */
async function preprocessImageCanvas(file: File | Blob): Promise<{
  canvas: HTMLCanvasElement;
  wasCropped: boolean;
}> {
  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const analysisCanvas = document.createElement("canvas");
  analysisCanvas.width = srcW;
  analysisCanvas.height = srcH;
  const aCtx = analysisCanvas.getContext("2d", { willReadFrequently: true });
  if (!aCtx) throw new Error("Canvas 2D context unavailable");

  aCtx.fillStyle = "#ffffff";
  aCtx.fillRect(0, 0, srcW, srcH);
  aCtx.drawImage(img, 0, 0, srcW, srcH);

  let cmin = 0;
  let cmax = srcW;
  let rmin = 0;
  let rmax = srcH;
  let wasCropped = false;

  // Auto-crop ONLY when there is a clearly dark surrounding frame (like WhatsApp/PDF viewer)
  if (srcW >= 400 && srcH >= 300) {
    const imgData = aCtx.getImageData(0, 0, srcW, srcH).data;
    const yTop = Math.min(50, Math.floor(srcH * 0.1));
    const yBot = Math.max(srcH - 70, Math.floor(srcH * 0.9));
    const innerH = Math.max(1, yBot - yTop);

    const colMeans = new Float32Array(srcW);
    for (let x = 0; x < srcW; x++) {
      let sum = 0;
      let count = 0;
      for (let y = yTop; y < yBot; y += 2) {
        const idx = (y * srcW + x) * 4;
        const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
        sum += lum;
        count++;
      }
      colMeans[x] = count > 0 ? sum / count : 0;
    }

    let firstCol = -1;
    let lastCol = -1;
    for (let x = 0; x < srcW; x++) {
      if (colMeans[x] > 115) {
        if (firstCol === -1) firstCol = x;
        lastCol = x;
      }
    }

    if (firstCol !== -1 && lastCol - firstCol > 150 && lastCol - firstCol < srcW * 0.92) {
      let firstRow = -1;
      let lastRow = -1;
      for (let y = yTop; y < yBot; y++) {
        let sum = 0;
        let count = 0;
        for (let x = firstCol; x < lastCol; x += 2) {
          const idx = (y * srcW + x) * 4;
          const lum = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
          sum += lum;
          count++;
        }
        const rowMean = count > 0 ? sum / count : 0;
        if (rowMean > 115) {
          if (firstRow === -1) firstRow = y;
          lastRow = y;
        }
      }

      if (firstRow !== -1 && lastRow - firstRow > innerH * 0.35) {
        cmin = Math.max(0, firstCol - 6);
        cmax = Math.min(srcW, lastCol + 6);
        rmin = Math.max(0, firstRow - 6);
        rmax = Math.min(srcH, lastRow + 6);
        wasCropped = true;
      }
    }
    // Trim thin dark vertical/horizontal scanner or screenshot borders on outer 8% edges
    const maxEdgeX = Math.floor(srcW * 0.08);
    const maxEdgeY = Math.floor(srcH * 0.08);
    if (!wasCropped) {
      let lx = 0;
      while (lx < maxEdgeX && colMeans[lx] < 160) lx++;
      let rx = srcW - 1;
      while (rx > srcW - 1 - maxEdgeX && colMeans[rx] < 160) rx--;
      if (lx > 0 || rx < srcW - 1) {
        cmin = lx;
        cmax = rx + 1;
        wasCropped = true;
      }
      let ty = 0;
      while (ty < maxEdgeY) {
        let sum = 0; let cnt = 0;
        for (let x = cmin; x < cmax; x += 4) {
          const idx = (ty * srcW + x) * 4;
          sum += 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
          cnt++;
        }
        if (cnt > 0 && sum / cnt < 160) ty++;
        else break;
      }
      let by = srcH - 1;
      while (by > srcH - 1 - maxEdgeY) {
        let sum = 0; let cnt = 0;
        for (let x = cmin; x < cmax; x += 4) {
          const idx = (by * srcW + x) * 4;
          sum += 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
          cnt++;
        }
        if (cnt > 0 && sum / cnt < 160) by--;
        else break;
      }
      if (ty > 0 || by < srcH - 1) {
        rmin = ty;
        rmax = by + 1;
        wasCropped = true;
      }
    }
  }

  const cropW = Math.max(1, cmax - cmin);
  const cropH = Math.max(1, rmax - rmin);

  const MAX_WIDTH = 2400;
  const MIN_WIDTH = 1800;
  let scale = 1;
  if (cropW < MIN_WIDTH) {
    scale = Math.min(3.0, 2200 / cropW);
  } else if (cropW > MAX_WIDTH) {
    scale = MAX_WIDTH / cropW;
  }

  const scaledW = Math.round(cropW * scale);
  const scaledH = Math.round(cropH * scale);
  const pad = 24;
  const outW = scaledW + pad * 2;
  const outH = scaledH + pad * 2;

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const oCtx = outCanvas.getContext("2d", { willReadFrequently: true });
  if (!oCtx) throw new Error("Output canvas context unavailable");

  oCtx.fillStyle = "#ffffff";
  oCtx.fillRect(0, 0, outW, outH);
  oCtx.imageSmoothingEnabled = true;
  oCtx.imageSmoothingQuality = "high";
  oCtx.drawImage(analysisCanvas, cmin, rmin, cropW, cropH, pad, pad, scaledW, scaledH);

  // Clean grayscale conversion (best accuracy in benchmarks vs washout / Otsu)
  const outData = oCtx.getImageData(0, 0, outW, outH);
  const d = outData.data;
  for (let i = 0; i < d.length; i += 4) {
    const gray = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = gray;
    d[i + 1] = gray;
    d[i + 2] = gray;
  }
  oCtx.putImageData(outData, 0, 0);

  return { canvas: outCanvas, wasCropped };
}

export async function runBrowserOcr(
  file: File | Blob,
  options?: {
    onProgress?: (p: BrowserOcrProgress) => void;
    signal?: AbortSignal;
  }
): Promise<BrowserOcrResult> {
  const onProgress = options?.onProgress;
  const signal = options?.signal;

  if (signal?.aborted) {
    throw new DOMException("OCR cancelled", "AbortError");
  }

  onProgress?.({ stage: "Preparing & cropping image...", progress: 5 });
  const { canvas, wasCropped } = await preprocessImageCanvas(file);

  if (signal?.aborted) {
    throw new DOMException("OCR cancelled", "AbortError");
  }

  activeProgressCb = onProgress || null;
  try {
    const worker = await getBrowserWorker();
    const { PSM } = await import("tesseract.js");

    // Pass 1: SINGLE_BLOCK + 300 DPI + preserved spacing keeps table rows intact left-to-right
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      preserve_interword_spaces: "1",
      user_defined_dpi: "300",
    });

    if (signal?.aborted) {
      throw new DOMException("OCR cancelled", "AbortError");
    }

    let bestResult = await worker.recognize(canvas);
    let bestConf = Math.round(bestResult.data?.confidence || 0);
    let bestText = bestResult.data?.text || "";
    let bestScore = scoreOcrCandidate(bestText, bestConf);

    const firstParsed = parseOcrText(bestText);

    // Pass 2: if few items or low confidence, also test PSM.AUTO and pick higher parsed quality
    if ((firstParsed.items.length < 2 || bestConf < 60) && !signal?.aborted) {
      onProgress?.({ stage: "Checking alternate layout for better accuracy...", progress: 85 });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: "1",
        user_defined_dpi: "300",
      });
      const altResult = await worker.recognize(canvas);
      const altConf = Math.round(altResult.data?.confidence || 0);
      const altText = altResult.data?.text || "";
      const altScore = scoreOcrCandidate(altText, altConf);

      if (altScore > bestScore) {
        bestResult = altResult;
        bestConf = altConf;
        bestText = altText;
        bestScore = altScore;
      }
    }

    // Also try SPARSE_TEXT fallback ONLY when both SINGLE_BLOCK & AUTO captured very little text
    if (bestText.trim().length < 80 && !signal?.aborted) {
      onProgress?.({ stage: "Retrying full-page text scan...", progress: 92 });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_COLUMN,
        preserve_interword_spaces: "1",
        user_defined_dpi: "300",
      });
      const colResult = await worker.recognize(canvas);
      const colConf = Math.round(colResult.data?.confidence || 0);
      const colText = colResult.data?.text || "";
      if (scoreOcrCandidate(colText, colConf) > bestScore) {
        bestResult = colResult;
        bestConf = colConf;
        bestText = colText;
      }
    }

    if (signal?.aborted) {
      throw new DOMException("OCR cancelled", "AbortError");
    }

    return {
      rawText: bestText,
      confidence: bestConf,
      width: canvas.width,
      height: canvas.height,
      wasCropped,
    };
  } finally {
    activeProgressCb = null;
  }
}
