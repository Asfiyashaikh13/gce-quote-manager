import { createWorker, PSM } from "tesseract.js";
import path from "path";
import fs from "fs";
import { exec } from "child_process";
import { promisify } from "util";
import {
  ExtractedLineItem,
  ExtractedQuotationDoc,
  parseOcrText,
} from "./parseText";

export type { ExtractedLineItem, ExtractedQuotationDoc };
export { parseOcrText };

const execAsync = promisify(exec);

// Reusable server-side OCR Worker instance
let cachedWorkerPromise: ReturnType<typeof createWorker> | null = null;

async function getWorker() {
  if (!cachedWorkerPromise) {
    const tessdataPath = path.resolve("./public/tessdata");
    const workerPath = path.resolve("./node_modules/tesseract.js/src/worker-script/node/index.js");
    const corePath = path.resolve("./node_modules/tesseract.js-core");

    cachedWorkerPromise = createWorker("eng", 1, {
      workerPath,
      corePath,
      langPath: tessdataPath,
      cacheMethod: "readOnly",
      gzip: false,
    }).catch((err) => {
      console.warn("Failed to create Tesseract worker:", err);
      cachedWorkerPromise = null;
      throw err;
    });
  }
  return cachedWorkerPromise;
}

async function getWorkerWithTimeout(ms = 4000) {
  const timeoutPromise = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`Tesseract worker init exceeded ${ms}ms`)), ms)
  );
  return Promise.race([getWorker(), timeoutPromise]);
}

/**
 * Preprocess image using python crop script when available (local environment).
 * Safely returns original image path if Python/PIL is unavailable (e.g. serverless).
 */
async function preprocessImage(inputPath: string): Promise<string> {
  const outputPath = path.join("/tmp", `ocr_prep_${Date.now()}_${path.basename(inputPath)}`);
  const cropScript = path.resolve("./scripts/ocr-crop.py");

  try {
    if (fs.existsSync(cropScript)) {
      await execAsync(`python3 "${cropScript}" "${inputPath}" "${outputPath}"`, { timeout: 2500 });
      if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1000) {
        return outputPath;
      }
    }
  } catch (err) {
    console.warn("Python crop preprocessing skipped:", err);
  }

  return inputPath;
}

/**
 * Runs real OCR on an image file and parses the extracted text into a structured quotation.
 * Throws a clear error if OCR cannot read text — NEVER returns fake sample data.
 */
export async function parseQuotationImage(imageFilePath: string): Promise<ExtractedQuotationDoc> {
  const preprocessed = await preprocessImage(imageFilePath);
  let rawText = "";

  try {
    const worker = await getWorkerWithTimeout(5000);
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
      preserve_interword_spaces: "1",
      user_defined_dpi: "300",
    });
    const ocrTask = worker.recognize(preprocessed).then((r) => r.data?.text || "");
    const timeoutTask = new Promise<string>((_, reject) => {
      setTimeout(() => reject(new Error("OCR processing timed out")), 15000);
    });
    rawText = await Promise.race([ocrTask, timeoutTask]);
  } finally {
    if (preprocessed !== imageFilePath && fs.existsSync(/*turbopackIgnore: true*/ preprocessed)) {
      try {
        fs.unlinkSync(/*turbopackIgnore: true*/ preprocessed);
      } catch {}
    }
  }

  if (!rawText || rawText.trim().length < 5) {
    throw new Error("No readable text found in image. Please upload a clearer quotation image or enter details manually.");
  }

  return parseOcrText(rawText);
}

/**
 * Extracts text from digital vector PDFs or OCRs embedded raster pages in scanned PDFs.
 * Throws a clear error if extraction fails — NEVER returns fake sample data.
 */
export async function parseQuotationPdf(pdfFilePath: string): Promise<ExtractedQuotationDoc> {
  const scriptPath = path.resolve("./scripts/pdf-extract.py");
  if (!fs.existsSync(scriptPath)) {
    throw new Error("PDF text extractor is unavailable in this environment. Please upload a screenshot/photo (JPG/PNG) of the PDF instead.");
  }

  let parsed: {
    success?: boolean;
    hasText?: boolean;
    text?: string;
    imagePaths?: string[];
    error?: string;
  };

  try {
    const { stdout } = await execAsync(`python3 "${scriptPath}" "${pdfFilePath}"`, { timeout: 6000 });
    parsed = JSON.parse(stdout);
  } catch (err) {
    throw new Error(
      `Server could not extract text from this PDF (${err instanceof Error ? err.message : "extractor unavailable"}). Please upload a JPG/PNG screenshot of the quotation instead.`
    );
  }

  if (!parsed.success) {
    throw new Error(parsed.error || "Could not read PDF file. Please try uploading a JPG/PNG image instead.");
  }

  if (parsed.hasText && parsed.text && parsed.text.trim().length > 20) {
    return parseOcrText(parsed.text);
  }

  if (parsed.imagePaths && parsed.imagePaths.length > 0) {
    const firstPage = parsed.imagePaths[0];
    try {
      return await parseQuotationImage(firstPage);
    } finally {
      for (const p of parsed.imagePaths) {
        try {
          if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch {}
      }
    }
  }

  throw new Error("No readable text or image found in PDF. Please upload a clearer JPG/PNG screenshot of the quotation.");
}
