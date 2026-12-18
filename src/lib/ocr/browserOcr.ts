"use client";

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

/**
 * Loads an image File/Blob into an HTMLImageElement.
 */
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

/**
 * Pure client-side equivalent of ocr-crop.py:
 * 1. Detects and trims dark viewer UI borders (WhatsApp/Chrome PDF viewers).
 * 2. Upscales small documents to ~1800px width for crisp OCR accuracy.
 * 3. Applies gentle luminance contrast enhancement so blue/light table text reads sharply.
 */
async function preprocessImageCanvas(file: File | Blob): Promise<{
  canvas: HTMLCanvasElement;
  wasCropped: boolean;
}> {
  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  // Draw source image onto analysis canvas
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

  // Auto-crop dark viewer margins when image is large enough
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

    // Only crop if there is a meaningful dark frame (>8% of width trimmed)
    if (firstCol !== -1 && lastCol - firstCol > 150 && lastCol - firstCol < srcW * 0.94) {
      const innerW = lastCol - firstCol;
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
  }

  const cropW = Math.max(1, cmax - cmin);
  const cropH = Math.max(1, rmax - rmin);

  // Clean grayscale conversion — cap upscale to 2x so small tall A4 screenshots don't blur
  const MAX_WIDTH = 2400;
  const MIN_WIDTH = 1600;
  let scale = 1;
  if (cropW < MIN_WIDTH) {
    scale = Math.min(2.2, 2000 / cropW);
  } else if (cropW > MAX_WIDTH) {
    scale = MAX_WIDTH / cropW;
  }

  const outW = Math.round(cropW * scale);
  const outH = Math.round(cropH * scale);

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const oCtx = outCanvas.getContext("2d", { willReadFrequently: true });
  if (!oCtx) throw new Error("Output canvas context unavailable");

  oCtx.fillStyle = "#ffffff";
  oCtx.fillRect(0, 0, outW, outH);
  oCtx.imageSmoothingEnabled = true;
  oCtx.imageSmoothingQuality = "high";
  oCtx.drawImage(analysisCanvas, cmin, rmin, cropW, cropH, 0, 0, outW, outH);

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

  onProgress?.({ stage: "Enhancing & cropping document image...", progress: 5 });
  const { canvas, wasCropped } = await preprocessImageCanvas(file);

  if (signal?.aborted) {
    throw new DOMException("OCR cancelled", "AbortError");
  }

  activeProgressCb = onProgress || null;
  try {
    const worker = await getBrowserWorker();
    const { PSM } = await import("tesseract.js");

    // Pass 1: SINGLE_BLOCK keeps table rows intact on one line
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      preserve_interword_spaces: "1",
    });

    if (signal?.aborted) {
      throw new DOMException("OCR cancelled", "AbortError");
    }

    let bestResult = await worker.recognize(canvas);
    let bestConf = Math.round(bestResult.data?.confidence || 0);

    // Pass 2: if confidence is weak on bordered/A4 layouts, also try AUTO and keep the winner
    if (bestConf < 55 && !signal?.aborted) {
      onProgress?.({ stage: "Retrying with alternate page layout...", progress: 85 });
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: "1",
      });
      const altResult = await worker.recognize(canvas);
      const altConf = Math.round(altResult.data?.confidence || 0);
      if (altConf > bestConf + 3) {
        bestResult = altResult;
        bestConf = altConf;
      }
    }

    if (signal?.aborted) {
      throw new DOMException("OCR cancelled", "AbortError");
    }

    return {
      rawText: bestResult.data?.text || "",
      confidence: bestConf,
      width: canvas.width,
      height: canvas.height,
      wasCropped,
    };
  } finally {
    activeProgressCb = null;
  }
}
