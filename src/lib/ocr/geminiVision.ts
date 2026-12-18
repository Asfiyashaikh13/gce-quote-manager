import type { ExtractedQuotationDoc, ExtractedLineItem } from "./parseText";

const GEMINI_MODEL = process.env.GEMINI_OCR_MODEL || "gemini-2.5-flash";

const EXTRACTION_PROMPT = `You are a high-precision OCR and invoice extraction assistant for Glass Care Enterprises (GCE), an Indian glass & aluminium quotation business.

Read this quotation, estimate, bill, or invoice carefully (image or PDF) and extract ALL exact details into JSON.

Rules:
- Read EVERY number, dimension, quantity, rate, amount, phone number, GSTIN, date, and total EXACTLY as printed. Do NOT guess, invent, or hallucinate missing fields.
- Ignore Glass Care Enterprises' OWN company details as the customer:
  - Own company name: "Glass Care Enterprises" / "GC Enterprises"
  - Own GSTIN: "29BNYPN6916L1ZU"
  - Own phone: "9045988552" / "91-9045988552"
  - Own address: "No. 122/1 Kogilu Main Road, Bellahalli Cross, Yelahanka, Bengaluru"
- Extract the CUSTOMER's name, project/building/village, flat/unit/location, phone, and GSTIN (if printed).
- Extract EVERY line item row from the table. For each item:
  - "category": one of "Glass", "Aluminium", "Aluminium Door", "Mirror", "Racks", "Hardware", or "Other"
  - "itemName": concise item name
  - "description": full printed description including any spec/notes
  - "height": numeric height/length in mm (0 if not specified; convert inches/ft ONLY if clearly marked with "in"/"ft", otherwise keep printed mm number)
  - "width": numeric width in mm (0 if not specified)
  - "thickness": numeric depth/thickness in mm if specified, else null
  - "quantity": numeric qty (default 1 if only area/measure is printed)
  - "rate": numeric unit rate (0 if not printed)
  - "amount": numeric line amount (0 if not printed)
  - "sqft": numeric sqft/cft measure if printed, else null
- "docType": must be one of "Bill", "Invoice", "Estimate", "Quotation"
- "date": ISO format YYYY-MM-DD (if printed as DD/MM/YYYY convert it; if missing use "")
- "paymentMode": one of "Paid", "Pending", "In Progress"
- "totals": exact numeric values for subtotal, cgst, sgst, igst, payable (Grand Total / Balance Due). Use 0 if not printed.
- "rawText": concise transcription of the key printed text lines.

Return ONLY valid JSON matching this exact structure:
{
  "docType": "Quotation",
  "quoteNumber": "",
  "date": "",
  "state": "Karnataka",
  "paymentMode": "Pending",
  "paidAmount": 0,
  "customer": {
    "name": "",
    "project": "",
    "location": "",
    "phone": "",
    "gstin": ""
  },
  "items": [
    {
      "category": "Glass",
      "itemName": "",
      "description": "",
      "height": 0,
      "width": 0,
      "thickness": null,
      "quantity": 1,
      "rate": 0,
      "amount": 0,
      "sqft": null
    }
  ],
  "totals": {
    "subtotal": 0,
    "cgst": 0,
    "sgst": 0,
    "igst": 0,
    "payable": 0
  },
  "rawText": ""
}`;

function toNum(v: unknown, fallback = 0): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = parseFloat(v.replace(/[₹,\s]|Rs\.?|INR/gi, ""));
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function normalizeDocType(v: unknown): ExtractedQuotationDoc["docType"] {
  const s = String(v || "").toLowerCase();
  if (s.includes("invoice")) return "Invoice";
  if (s.includes("bill")) return "Bill";
  if (s.includes("estimate")) return "Estimate";
  return "Quotation";
}

function normalizePaymentMode(v: unknown): ExtractedQuotationDoc["paymentMode"] {
  const s = String(v || "").toLowerCase();
  if (s.includes("paid")) return "Paid";
  if (s.includes("progress") || s.includes("partial")) return "In Progress";
  return "Pending";
}

export function isGeminiVisionConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || "").trim());
}

export async function extractQuotationWithGemini(
  buffer: Buffer,
  mimeType: string
): Promise<ExtractedQuotationDoc> {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
  }

  const normalizedMime =
    mimeType && (mimeType.startsWith("image/") || mimeType === "application/pdf")
      ? mimeType
      : "image/jpeg";

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: EXTRACTION_PROMPT },
            {
              inline_data: {
                mime_type: normalizedMime,
                data: buffer.toString("base64"),
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini Vision API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const payload = await res.json();
  const textContent = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!textContent || typeof textContent !== "string") {
    throw new Error("Gemini Vision returned an empty response");
  }

  const cleanJson = textContent
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();

  const parsed = JSON.parse(cleanJson);
  const rawItems: unknown[] = Array.isArray(parsed?.items) ? parsed.items : [];

  const items: ExtractedLineItem[] = rawItems.map((raw, idx) => {
    const it = (raw || {}) as Record<string, unknown>;
    const desc = String(it.description || it.itemName || `Item #${idx + 1}`).trim();
    const itemName = String(it.itemName || desc).trim();
    const thickness = it.thickness != null ? toNum(it.thickness, 0) : 0;
    const sqft = it.sqft != null ? toNum(it.sqft, 0) : 0;
    return {
      id: `ai-item-${idx + 1}-${Date.now()}`,
      category: String(it.category || "Glass").trim(),
      itemName,
      description: desc,
      height: toNum(it.height, 0),
      width: toNum(it.width, 0),
      ...(thickness > 0 ? { thickness } : {}),
      quantity: Math.max(0.01, toNum(it.quantity, 1)),
      rate: toNum(it.rate, 0),
      amount: toNum(it.amount, 0),
      ...(sqft > 0 ? { sqft } : {}),
    };
  });

  const subtotalFromItems =
    Math.round(items.reduce((sum, it) => sum + (it.amount || 0), 0) * 100) / 100;
  const subtotal = toNum(parsed?.totals?.subtotal, 0) || subtotalFromItems;
  const cgst = toNum(parsed?.totals?.cgst, 0);
  const sgst = toNum(parsed?.totals?.sgst, 0);
  const igst = toNum(parsed?.totals?.igst, 0);
  const payable =
    toNum(parsed?.totals?.payable, 0) ||
    Math.round((subtotal + cgst + sgst + igst) * 100) / 100;
  const paymentMode = normalizePaymentMode(parsed?.paymentMode);

  const gstin = String(parsed?.customer?.gstin || "").trim();
  const quoteNumber =
    String(parsed?.quoteNumber || "").trim() || `GCE-IMP-${Date.now().toString().slice(-4)}`;
  const dateStr =
    typeof parsed?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date.trim())
      ? parsed.date.trim()
      : new Date().toISOString().split("T")[0];

  return {
    docType: normalizeDocType(parsed?.docType),
    quoteNumber,
    date: dateStr,
    state: String(parsed?.state || "Karnataka").trim() || "Karnataka",
    paymentMode,
    paidAmount: paymentMode === "Paid" ? payable : toNum(parsed?.paidAmount, 0),
    customer: {
      name: String(parsed?.customer?.name || "").trim(),
      project: String(parsed?.customer?.project || "").trim(),
      location: String(parsed?.customer?.location || "").trim(),
      phone: String(parsed?.customer?.phone || "").trim(),
      ...(gstin ? { gstin } : {}),
    },
    items,
    totals: {
      subtotal,
      cgst,
      sgst,
      igst,
      payable,
    },
    rawOcrText: String(parsed?.rawText || "").trim(),
  };
}
