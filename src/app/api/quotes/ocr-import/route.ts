import { NextResponse } from "next/server";
import { parseQuotationImage, parseQuotationPdf, parseOcrText } from "@/lib/ocr/parser";
import { extractQuotationWithGemini, isGeminiVisionConfigured } from "@/lib/ocr/geminiVision";
import fs from "fs";
import path from "path";
import os from "os";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function inferMimeType(fileName: string, headerMime?: string): string {
  if (headerMime && (headerMime.startsWith("image/") || headerMime === "application/pdf")) {
    return headerMime;
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

export async function POST(request: Request) {
  let fileName = `upload_${Date.now()}.jpg`;
  let fileMime = "";
  let preferVisionOnly = false;

  try {
    const contentType = request.headers.get("content-type") || "";
    let buffer: Buffer | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file") as File | null;
      preferVisionOnly = formData.get("preferVision") === "1";
      if (!file) {
        return NextResponse.json(
          { success: false, error: "No quotation file provided." },
          { status: 400 }
        );
      }
      const arrayBuffer = await file.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      fileName = file.name || fileName;
      fileMime = file.type || "";
    } else {
      const body = await request.json().catch(() => null);
      preferVisionOnly = Boolean(body?.preferVision);

      if (typeof body?.rawText === "string") {
        const trimmed = body.rawText.trim();
        if (trimmed.length < 5) {
          return NextResponse.json(
            { success: false, error: "No readable text provided to parse." },
            { status: 422 }
          );
        }
        const quotation = parseOcrText(trimmed);
        return NextResponse.json({
          success: true,
          engine: "text",
          message: "Quotation text parsed successfully",
          quotation,
        });
      }

      if (body?.imageBase64) {
        const mimeMatch = String(body.imageBase64).match(/^data:((?:image|application)\/[\w.+-]+);base64,/);
        if (mimeMatch) fileMime = mimeMatch[1];
        const base64Data = String(body.imageBase64).replace(/^data:(?:image|application)\/[\w.+-]+;base64,/, "");
        buffer = Buffer.from(base64Data, "base64");
      }
      if (body?.fileName) fileName = body.fileName;
    }

    if (!buffer || buffer.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Invalid request. Please provide an image file, PDF document, or extracted text.",
        },
        { status: 400 }
      );
    }

    const mimeType = inferMimeType(fileName, fileMime);
    const isPdf = mimeType === "application/pdf" || fileName.toLowerCase().endsWith(".pdf");

    // 1. Primary path: Gemini Vision AI (accurate on ANY quotation photo, screenshot, or PDF)
    if (isGeminiVisionConfigured()) {
      try {
        const quotation = await extractQuotationWithGemini(buffer, mimeType);
        return NextResponse.json({
          success: true,
          engine: "gemini",
          visionConfigured: true,
          message: isPdf
            ? "Quotation extracted from PDF with AI Vision"
            : "Quotation extracted from image with AI Vision",
          quotation,
        });
      } catch (aiErr) {
        const aiMessage = aiErr instanceof Error ? aiErr.message : String(aiErr);
        console.warn("Gemini Vision failed:", aiMessage);
        if (preferVisionOnly) {
          return NextResponse.json(
            {
              success: false,
              visionConfigured: true,
              error: aiMessage,
            },
            { status: 422 }
          );
        }
      }
    } else if (preferVisionOnly) {
      // Fast return so the browser runs offline Tesseract fallback immediately
      return NextResponse.json(
        {
          success: false,
          visionConfigured: false,
          error: "GEMINI_API_KEY not configured",
        },
        { status: 200 }
      );
    }

    // 2. Fallback path: local Tesseract / Python PDF extractor
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const tempFilePath = path.join(
      os.tmpdir(),
      `doc_import_${Date.now()}_${safeName}${isPdf && !safeName.endsWith(".pdf") ? ".pdf" : ""}`
    );
    fs.writeFileSync(tempFilePath, buffer);

    try {
      const parsePromise = isPdf
        ? parseQuotationPdf(tempFilePath)
        : parseQuotationImage(tempFilePath);

      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Server OCR timed out. Please try uploading a JPG/PNG image or add GEMINI_API_KEY for AI Vision.")), 20000)
      );

      const quotation = await Promise.race([parsePromise, timeoutPromise]);

      return NextResponse.json({
        success: true,
        engine: "tesseract",
        visionConfigured: isGeminiVisionConfigured(),
        message: isPdf
          ? "Quotation parsed from PDF document"
          : "Quotation parsed from image",
        quotation,
      });
    } catch (parseErr) {
      const message =
        parseErr instanceof Error
          ? parseErr.message
          : "Could not read text from this document. Please upload a clearer JPG/PNG image or enter details manually.";
      console.warn("OCR import failed:", message);
      return NextResponse.json(
        {
          success: false,
          visionConfigured: isGeminiVisionConfigured(),
          error: message,
        },
        { status: 422 }
      );
    } finally {
      try {
        if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
      } catch (err) {
        console.warn("Failed to delete temp file:", err);
      }
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unexpected error processing document.";
    console.error("Quotation import error:", message);
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
