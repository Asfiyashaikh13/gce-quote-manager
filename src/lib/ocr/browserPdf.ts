"use client";

export interface BrowserPdfResult {
  mode: "text" | "rendered";
  rawText: string;
  pageCount: number;
  previewBlob?: Blob;
  renderedCanvas?: HTMLCanvasElement;
}

interface TextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
}

/**
 * Extracts text directly from digital PDFs in the browser (100% exact, zero API key, zero Python).
 * Preserves horizontal table rows by grouping items with similar Y coordinates and sorting by X.
 * If the PDF is a scanned/image PDF (< 30 chars of text), renders page 1 to a crisp canvas for OCR.
 */
export async function extractPdfInBrowser(file: File): Promise<BrowserPdfResult> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const pageLines: string[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const rawItems = content.items as TextItemLike[];

    // Bucket text items by Y coordinate (rounded to ~3pt rows)
    const rows: Array<{ y: number; items: Array<{ x: number; w: number; str: string }> }> = [];

    for (const item of rawItems) {
      const str = (item.str || "").trim();
      if (!str) continue;
      const x = item.transform?.[4] ?? 0;
      const y = item.transform?.[5] ?? 0;
      const w = item.width ?? 0;

      let bucket = rows.find((r) => Math.abs(r.y - y) <= 3.5);
      if (!bucket) {
        bucket = { y, items: [] };
        rows.push(bucket);
      }
      bucket.items.push({ x, w, str });
    }

    // Sort top-to-bottom (higher Y first in PDF coordinate space)
    rows.sort((a, b) => b.y - a.y);

    for (const row of rows) {
      row.items.sort((a, b) => a.x - b.x);
      let line = "";
      let prevEnd = -1;
      for (const it of row.items) {
        if (prevEnd >= 0) {
          const gap = it.x - prevEnd;
          line += gap > 18 ? "   " : " ";
        }
        line += it.str;
        prevEnd = it.x + it.w;
      }
      if (line.trim()) pageLines.push(line.trim());
    }
  }

  const fullText = pageLines.join("\n").trim();

  if (fullText.length >= 30) {
    // Also render small preview thumbnail of page 1 for visual comparison
    let previewBlob: Blob | undefined;
    try {
      const page1 = await pdf.getPage(1);
      const vp = page1.getViewport({ scale: 0.6 });
      const c = document.createElement("canvas");
      c.width = vp.width;
      c.height = vp.height;
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, c.width, c.height);
        await page1.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
        previewBlob = await new Promise<Blob | undefined>((res) =>
          c.toBlob((b) => res(b || undefined), "image/png")
        );
      }
    } catch {}

    return {
      mode: "text",
      rawText: fullText,
      pageCount: pdf.numPages,
      previewBlob,
    };
  }

  // Scanned/photo PDF: render page 1 at high resolution (~2200px wide) for OCR
  const page1 = await pdf.getPage(1);
  const baseVp = page1.getViewport({ scale: 1 });
  const targetScale = Math.min(3.5, Math.max(1.5, 2200 / Math.max(1, baseVp.width)));
  const vp = page1.getViewport({ scale: targetScale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable for PDF rendering");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page1.render({ canvasContext: ctx, viewport: vp, canvas }).promise;

  const previewBlob = await new Promise<Blob | undefined>((res) =>
    canvas.toBlob((b) => res(b || undefined), "image/png")
  );

  return {
    mode: "rendered",
    rawText: "",
    pageCount: pdf.numPages,
    previewBlob,
    renderedCanvas: canvas,
  };
}
