import { NextResponse } from "next/server";
import { parseQuotationImage, parseQuotationPdf, parseOcrText } from "@/lib/ocr/parser";
import fs from "fs";
import path from "path";
import os from "os";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  let fileName = `upload_${Date.now()}.jpg`;
  try {
    const contentType = request.headers.get("content-type") || "";

    let buffer: Buffer | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file") as File | null;
      if (!file) {
        return NextResponse.json(
          { success: false, error: "No quotation file provided." },
          { status: 400 }
        );
      }
      const arrayBuffer = await file.arrayBuffer();
      buffer = Buffer.from(arrayBuffer);
      fileName = file.name || fileName;
    } else {
      const body = await request.json().catch(() => null);

      // Direct text parsing support (e.g. client-side OCR output)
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
          message: "Quotation text parsed successfully",
          quotation,
        });
      }

      if (body?.imageBase64) {
        const base64Data = body.imageBase64.replace(/^data:(?:image|application)\/[\w.+-]+;base64,/, "");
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

    const isPdf = fileName.toLowerCase().endsWith(".pdf") || contentType.includes("application/pdf");

    // Save to temp file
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
        setTimeout(() => reject(new Error("Server OCR timed out. Please try uploading a JPG/PNG image (browser OCR) or enter details manually.")), 20000)
      );

      const quotation = await Promise.race([parsePromise, timeoutPromise]);

      return NextResponse.json({
        success: true,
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
