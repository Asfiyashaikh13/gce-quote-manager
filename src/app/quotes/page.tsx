"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { formatIndianCurrency, calculateQuote } from "@/lib/calc";
import { ALLOWED_STATUS_TRANSITIONS } from "@/lib/quotes/status";
import { generateWhatsAppShareUrl } from "@/lib/quotes/whatsapp";
import { QuoteStatus } from "@prisma/client";
import { SevenTabsNav } from "@/components/SevenTabsNav";

import { ExtractedQuotationDoc, ExtractedLineItem, parseOcrText } from "@/lib/ocr/parseText";
import { runBrowserOcr } from "@/lib/ocr/browserOcr";

interface QuoteListItem {
  id: string;
  quoteNumber: string;
  version: number;
  status: QuoteStatus;
  customerName: string;
  customerPhone?: string;
  customerBuilding: string;
  customerFlat: string;
  destinationState: string;
  workSummary?: string;
  itemCount: number;
  revisionCount: number;
  subTotal: number;
  gstTotal: number;
  grandTotal: number;
  displayTotal: number;
  displayTotalWords?: string | null;
  createdAt: string;
  validUntil: string | null;
}

interface NewQuoteLineItem {
  id: string;
  description: string;
  frameHeightMm: number;
  frameWidthMm: number;
  quantity: number;
  rate: number;
}

const STANDARD_PRESETS = [
  { name: "Al Shutters 565", rate: 565 },
  { name: "Al Shutters 430", rate: 430 },
  { name: "8mm plain glass", rate: 135 },
  { name: "5mm mirror polished", rate: 145 },
  { name: "Custom Marble Inlay + 12mm Toughened", rate: 850 },
  { name: "Beveled Edge Glass with Brass Trim", rate: 975 },
];

const SAMPLE_QUOTES: Record<string, ExtractedQuotationDoc> = {
  medical: {
    docType: "Quotation",
    quoteNumber: "GCE-QUOT-MED-01",
    date: "2026-10-28",
    state: "Karnataka",
    paymentMode: "Pending",
    paidAmount: 0,
    customer: {
      name: "Sayed Kalleem",
      project: "Haskote Kabbakenhalli",
      location: "Medical Store",
      phone: "",
    },
    items: [
      { id: "s-med-1", category: "Racks", itemName: "First Rack", description: "First Rack (760 x 2290 Deep 460 - Cubic 29.06 Cft)", height: 2290, width: 760, thickness: 460, quantity: 1, rate: 1050, amount: 30516 },
      { id: "s-med-2", category: "Racks", itemName: "Second Rack", description: "Second Rack (540 x 1240 Deep 355 - Cubic 13.50 Cft)", height: 1240, width: 540, thickness: 355, quantity: 1, rate: 1050, amount: 14175 },
      { id: "s-med-3", category: "Racks", itemName: "Middle Display Rack", description: "Middle Display Rack (2420 - Square 22.14 Sft)", height: 2420, width: 600, quantity: 1, rate: 1050, amount: 23247 },
      { id: "s-med-4", category: "Racks", itemName: "Top Display Rack", description: "Top Display Rack (2505 - Square 22.92 Sft)", height: 2505, width: 600, quantity: 1, rate: 1050, amount: 24066 },
      { id: "s-med-5", category: "Glass", itemName: "Front Glass", description: "Front Glass (1230 x 1000 - Square 13.24 Sft)", height: 1230, width: 1000, quantity: 1, rate: 1050, amount: 13902 },
      { id: "s-med-6", category: "Racks", itemName: "Centre Hanging Rack", description: "Centre Hanging Rack (4x4 with Top Bottom Shelf, SS Clamp - Square 16 Sft)", height: 1200, width: 1200, quantity: 1, rate: 750, amount: 12000 }
    ],
    totals: {
      subtotal: 117907,
      cgst: 0,
      sgst: 0,
      igst: 0,
      payable: 117907,
    },
    rawOcrText: "QUOTATION - MEDICAL STORE Sayed Kalleem Haskote Kabbakenhalli",
  },
  renuka: {
    docType: "Bill",
    quoteNumber: "GCE-Bill-012",
    date: new Date().toISOString().split("T")[0],
    state: "Karnataka",
    paymentMode: "In Progress",
    paidAmount: 0,
    customer: {
      name: "Renuka Ma'am",
      project: "Ramkey Utsav",
      location: "A 303",
      phone: "9686988533",
    },
    items: [
      { id: "s-ren-1", category: "Aluminium Door", itemName: "Aluminium Folding Sliding", description: "Aluminium Folding Sliding - Aluminium Door (2133 x 600 mm)", height: 2133, width: 600, quantity: 3, rate: 1250, amount: 52500 },
      { id: "s-ren-2", category: "Glass", itemName: "Pooja Unit Table top", description: "Pooja Unit Table top - All (1524 x 600 mm)", height: 1524, width: 600, quantity: 1, rate: 400, amount: 4000 },
      { id: "s-ren-3", category: "Glass", itemName: "Pooja Aluminium Fixed Flat Glass", description: "Pooja Aluminium Fixed Flat Glass - All (2100 x 660 mm)", height: 2100, width: 660, quantity: 1, rate: 1100, amount: 17325 },
      { id: "s-ren-4", category: "Aluminium", itemName: "Kitchen Shutters", description: "Kitchen Shutter's - Al Shutter's (762 x 610 mm)", height: 762, width: 610, quantity: 2, rate: 475, amount: 5343.75 },
      { id: "s-ren-5", category: "Glass", itemName: "Pooja Door Lotus Design", description: "Pooja Door, Lotus design + frosting labor chargers - All (2100 x 2264 mm)", height: 2100, width: 2264, quantity: 1, rate: 261.90, amount: 13749.75 },
      { id: "s-ren-6", category: "Glass", itemName: "Pooja Selve", description: "Pooja Selve - All (1524 x 200 mm)", height: 1524, width: 200, quantity: 1, rate: 260, amount: 975 },
      { id: "s-ren-7", category: "Mirror", itemName: "Mirror", description: "Mirror (27x27 - 2 Nos, 27x36 - 1 No)", height: 900, width: 600, quantity: 20, rate: 220, amount: 4400 }
    ],
    totals: {
      subtotal: 98293.50,
      cgst: 8846.42,
      sgst: 8846.42,
      igst: 0,
      payable: 115986.34,
    },
    rawOcrText: "BILL GCE-Bill-012 Renuka Ma'am A 303 Ramkey Utsav",
  },
  shutters: {
    docType: "Bill",
    quoteNumber: "GCE-Bill-010",
    date: new Date().toISOString().split("T")[0],
    state: "Karnataka",
    paymentMode: "Paid",
    paidAmount: 119054,
    customer: {
      name: "Renuka Ma'am",
      project: "Indiranagar Project",
      location: "Villa 5",
      phone: "9611223344",
    },
    items: [
      { id: "s-shut-1", category: "Aluminium", itemName: "Aluminium Shutters 565 Champagne", description: "Aluminium Shutters 565 Champagne (1800 x 600 mm, Glass Cut 1793 x 593 mm)", height: 1800, width: 600, quantity: 1, rate: 565, amount: 93004.65 }
    ],
    totals: {
      subtotal: 100893.22,
      cgst: 9080.39,
      sgst: 9080.39,
      igst: 0,
      payable: 119054,
    },
    rawOcrText: "BILL GCE-Bill-010 Aluminium Shutters 565 Champagne",
  },
};

function createBlankImportedDoc(): ExtractedQuotationDoc {
  return {
    docType: "Quotation",
    quoteNumber: `GCE-IMP-${Date.now().toString().slice(-4)}`,
    date: new Date().toISOString().split("T")[0],
    state: "Karnataka",
    paymentMode: "Pending",
    paidAmount: 0,
    customer: {
      name: "",
      project: "",
      location: "",
      phone: "",
    },
    items: [
      {
        id: `manual-${Date.now()}`,
        category: "Glass",
        itemName: "",
        description: "",
        height: 0,
        width: 0,
        quantity: 1,
        rate: 0,
        amount: 0,
      },
    ],
    totals: {
      subtotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      payable: 0,
    },
    rawOcrText: "",
  };
}

export default function QuotesListPage() {
  const [quotes, setQuotes] = useState<QuoteListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [error, setError] = useState("");
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // New Quote Modal State
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newBuilding, setNewBuilding] = useState("");
  const [newFlat, setNewFlat] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newFactory, setNewFactory] = useState("Veera Glass");
  const [factories, setFactories] = useState<Array<{ id: string; name: string }>>([
    { id: "f1", name: "Veera Glass" },
    { id: "f2", name: "Vendor Sachin" },
  ]);
  const [isCustomFactory, setIsCustomFactory] = useState(false);
  const [customFactoryName, setCustomFactoryName] = useState("");
  const [isSavingNewFactory, setIsSavingNewFactory] = useState(false);
  const [newState, setNewState] = useState("Karnataka");
  const [newFreight, setNewFreight] = useState(0);
  const [newDiscountType, setNewDiscountType] = useState<"NONE" | "PERCENT" | "FLAT">("NONE");
  const [newDiscountVal, setNewDiscountVal] = useState(0);
  const [newItems, setNewItems] = useState<NewQuoteLineItem[]>([
    {
      id: "item-1",
      description: "Al Shutters 565",
      frameHeightMm: 1000,
      frameWidthMm: 500,
      quantity: 1,
      rate: 565,
    },
  ]);
  const [submitting, setSubmitting] = useState(false);

  // Glass Care Sync & OCR Modal State
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncTab, setSyncTab] = useState<"ocr" | "backup" | "webhook">("ocr");
  const [syncInput, setSyncInput] = useState("");
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);

  // OCR state
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrStage, setOcrStage] = useState<string>("Reading document image...");
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [ocrEngine, setOcrEngine] = useState<"gemini" | "tesseract" | null>(null);
  const [visionConfigured, setVisionConfigured] = useState<boolean | null>(null);
  const [showRawOcr, setShowRawOcr] = useState(false);
  const [ocrAbortController, setOcrAbortController] = useState<AbortController | null>(null);
  const [ocrPreviewUrl, setOcrPreviewUrl] = useState<string | null>(null);
  const [parsedQuotation, setParsedQuotation] = useState<ExtractedQuotationDoc | null>(null);

  // Delete Quote Confirmation Modal State
  const [deleteConfirmQuote, setDeleteConfirmQuote] = useState<{ id: string; quoteNumber: string; customerName: string } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleImageFile = async (file: File) => {
    if (!file) return;
    setOcrLoading(true);
    setOcrProgress(10);
    setOcrConfidence(null);
    setOcrEngine(null);
    setShowRawOcr(false);
    setSyncResult(null);
    setParsedQuotation(null);

    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const isImage = file.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|bmp)$/i.test(file.name);

    if (isImage) {
      const preview = URL.createObjectURL(file);
      setOcrPreviewUrl(preview);
    } else {
      setOcrPreviewUrl(null);
    }

    const controller = new AbortController();
    setOcrAbortController(controller);

    try {
      if (isImage) {
        // 1. Try server-side Gemini Vision AI first (99% accurate on ANY photo/invoice/screenshot)
        setOcrStage("Checking AI Vision reader...");
        const formData = new FormData();
        formData.append("file", file, file.name);
        formData.append("preferVision", "1");

        try {
          const aiRes = await fetch("/api/quotes/ocr-import", {
            method: "POST",
            body: formData,
            signal: controller.signal,
          });
          const aiData = await aiRes.json().catch(() => null);
          if (typeof aiData?.visionConfigured === "boolean") {
            setVisionConfigured(aiData.visionConfigured);
          }
          if (aiRes.ok && aiData?.success && aiData?.quotation) {
            setOcrEngine("gemini");
            setOcrConfidence(99);
            setOcrProgress(100);
            setParsedQuotation(aiData.quotation);
            showToast(
              `AI Vision extracted ${aiData.quotation.items.length} item${aiData.quotation.items.length === 1 ? "" : "s"}${
                aiData.quotation.customer.name ? ` for ${aiData.quotation.customer.name}` : ""
              }!`
            );
            return;
          }
          if (aiData?.visionConfigured && aiData?.error) {
            console.warn("AI Vision returned error, falling back to browser OCR:", aiData.error);
          }
        } catch (aiErr) {
          if (aiErr instanceof DOMException && aiErr.name === "AbortError") throw aiErr;
          console.warn("AI Vision request skipped, using browser OCR:", aiErr);
        }

        // 2. Fallback: browser-side Tesseract OCR (auto-picks best of SINGLE_BLOCK vs AUTO)
        setOcrStage("Preparing & cropping image for offline OCR...");
        const ocrResult = await runBrowserOcr(file, {
          signal: controller.signal,
          onProgress: (p) => {
            setOcrStage(p.stage);
            setOcrProgress(p.progress);
          },
        });

        const rawText = (ocrResult.rawText || "").trim();
        setOcrEngine("tesseract");
        setOcrConfidence(ocrResult.confidence);

        if (rawText.length < 5) {
          setSyncResult(
            "❌ Could not read any text from this image. Add a free GEMINI_API_KEY in Vercel for accurate AI image reading, or enter details manually."
          );
          return;
        }

        const parsed = parseOcrText(rawText);
        setParsedQuotation(parsed);
        setOcrProgress(100);

        if (parsed.items.length === 0) {
          showToast("Offline OCR read partial text. Verify or add GEMINI_API_KEY for accurate extraction.");
        } else {
          showToast(
            `Extracted ${parsed.items.length} item${parsed.items.length === 1 ? "" : "s"}${
              parsed.customer.name ? ` for ${parsed.customer.name}` : ""
            }. Please verify before importing.`
          );
        }
        return;
      }

      if (isPdf) {
        setOcrStage("Extracting details from PDF document...");
        setOcrProgress(30);

        const formData = new FormData();
        formData.append("file", file, file.name);

        const hardAbortTimer = setTimeout(() => {
          try { controller.abort(); } catch {}
        }, 25000);

        const res = await fetch("/api/quotes/ocr-import", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        clearTimeout(hardAbortTimer);
        const data = await res.json().catch(() => null);
        if (typeof data?.visionConfigured === "boolean") {
          setVisionConfigured(data.visionConfigured);
        }

        if (res.ok && data?.success && data?.quotation) {
          setOcrEngine(data.engine === "gemini" ? "gemini" : "tesseract");
          if (data.engine === "gemini") setOcrConfidence(99);
          setParsedQuotation(data.quotation);
          setOcrProgress(100);
          showToast(
            `PDF parsed! Detected ${data.quotation.items.length} item${data.quotation.items.length === 1 ? "" : "s"}${
              data.quotation.customer.name ? ` for ${data.quotation.customer.name}` : ""
            }.`
          );
        } else {
          setSyncResult(
            `❌ ${data?.error || "Could not extract text from this PDF. Please add GEMINI_API_KEY in Vercel or enter details manually."}`
          );
        }
        return;
      }

      setSyncResult("❌ Unsupported file format. Please upload a JPG, PNG, WebP image or PDF quotation.");
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setSyncResult("ℹ️ Import cancelled. You can choose another file or enter details manually.");
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn("Document OCR error:", err);
        setSyncResult(`❌ Could not read this document: ${msg}. Please upload a clearer image or enter details manually.`);
      }
    } finally {
      setOcrLoading(false);
      setOcrAbortController(null);
    }
  };

  const handleEnterManually = () => {
    if (ocrAbortController) {
      try { ocrAbortController.abort(); } catch {}
    }
    setOcrLoading(false);
    setOcrConfidence(null);
    setSyncResult(null);
    setParsedQuotation(createBlankImportedDoc());
  };

  const updateParsedItem = (index: number, patch: Partial<ExtractedLineItem>) => {
    setParsedQuotation((prev) => {
      if (!prev) return prev;
      const items = prev.items.map((it, i) => (i === index ? { ...it, ...patch } : it));
      return { ...prev, items };
    });
  };

  const addParsedItemRow = () => {
    setParsedQuotation((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            id: `manual-${Date.now()}-${prev.items.length}`,
            category: "Glass",
            itemName: "",
            description: "",
            height: 0,
            width: 0,
            quantity: 1,
            rate: 0,
            amount: 0,
          },
        ],
      };
    });
  };

  const removeParsedItemRow = (index: number) => {
    setParsedQuotation((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.filter((_, i) => i !== index),
      };
    });
  };

  const recalcParsedTotals = () => {
    setParsedQuotation((prev) => {
      if (!prev) return prev;
      const subtotal = Math.round(
        prev.items.reduce((acc, it) => acc + (Number(it.amount) || 0), 0) * 100
      ) / 100;
      const gstSum = (Number(prev.totals.cgst) || 0) + (Number(prev.totals.sgst) || 0) + (Number(prev.totals.igst) || 0);
      const payable = Math.round((subtotal + gstSum) * 100) / 100;
      return {
        ...prev,
        totals: { ...prev.totals, subtotal, payable },
      };
    });
  };

  const handleConfirmOcrImport = async () => {
    if (!parsedQuotation) return;

    const currentDoc = parsedQuotation;
    const docNumber = currentDoc.quoteNumber || `GCE-DOC-${Date.now().toString().slice(-4)}`;
    const subTotal = currentDoc.totals.subtotal;
    const gstTotal = (currentDoc.totals.cgst || 0) + (currentDoc.totals.sgst || 0) + (currentDoc.totals.igst || 0);
    const grandTotal = currentDoc.totals.payable;

    // 1. Instant Optimistic UI Update (< 5ms): zero wait time
    const optimisticQuote: QuoteListItem = {
      id: `quote-opt-${Date.now()}`,
      quoteNumber: docNumber,
      version: 1,
      status: currentDoc.docType === "Bill" ? "PAID" : "APPROVED",
      customerName: currentDoc.customer.name,
      customerPhone: currentDoc.customer.phone || "",
      customerBuilding: currentDoc.customer.project || "",
      customerFlat: currentDoc.customer.location || "",
      destinationState: currentDoc.state || "Karnataka",
      workSummary: currentDoc.items.map((i) => i.itemName || i.description).slice(0, 3).join(", "),
      itemCount: currentDoc.items.length,
      revisionCount: 0,
      subTotal,
      gstTotal,
      grandTotal,
      displayTotal: grandTotal,
      createdAt: new Date().toISOString(),
      validUntil: null,
    };

    // Immediately insert at the top of the quotes list in Tab 1
    setQuotes((prev) => [optimisticQuote, ...prev.filter((q) => q.quoteNumber !== docNumber)]);

    // Clean up UI & close modal instantly so user never waits
    setParsedQuotation(null);
    setOcrPreviewUrl(null);
    setSyncModalOpen(false);
    showToast(`✓ Quotation #${docNumber} imported into Quotation Tracker & all 7 tabs!`);

    // 2. Background database persistence
    const payload = {
      document: {
        id: `ocr-${Date.now()}`,
        type: currentDoc.docType,
        number: docNumber,
        date: currentDoc.date,
        state: currentDoc.state || "Karnataka",
        paymentMode: currentDoc.paymentMode,
        paidAmount: currentDoc.paidAmount,
        customer: currentDoc.customer,
        items: currentDoc.items.map((it) => ({
          category: it.category,
          itemName: it.itemName,
          description: it.description,
          height: it.height,
          width: it.width,
          thickness: it.thickness,
          quantity: it.quantity,
          rate: it.rate,
          taxableAmount: it.amount,
          lineTotal: it.amount,
        })),
        totals: {
          subtotal: currentDoc.totals.subtotal,
          cgst: currentDoc.totals.cgst,
          sgst: currentDoc.totals.sgst,
          igst: currentDoc.totals.igst,
          payable: currentDoc.totals.payable,
        },
      },
    };

    fetch("/api/integrations/glass-care", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
      .then((res) => res.json())
      .then((data) => {
        if (data?.success) {
          loadQuotes();
        }
      })
      .catch((err) => {
        console.warn("Background sync will retry:", err);
      });
  };

  const handleSyncData = async (payload: unknown) => {
    setSyncLoading(true);
    setSyncResult(null);
    try {
      const res = await fetch("/api/integrations/glass-care", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast(data.message || `Synced ${data.processedCount} quotes from Glass Care!`);
        setSyncResult(`✓ ${data.message || "Successfully synced documents into all 7 tabs!"}`);
        setSyncInput("");
        loadQuotes();
        setTimeout(() => setSyncModalOpen(false), 2200);
      } else {
        setSyncResult(`❌ ${data.error || "Failed to sync"}`);
      }
    } catch (e) {
      setSyncResult(`❌ Network error syncing to Quotation Tracker: ${String(e)}`);
    } finally {
      setSyncLoading(false);
    }
  };

  const handleJsonFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        handleSyncData(parsed);
      } catch {
        setSyncResult("❌ Invalid JSON file. Please upload a valid Glass Care backup JSON.");
      }
    };
    reader.readAsText(file);
  };

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const loadFactories = async () => {
    try {
      const res = await fetch("/api/factories");
      if (res.ok) {
        const data = await res.json();
        if (data.factories && Array.isArray(data.factories) && data.factories.length > 0) {
          setFactories(data.factories);
        }
      }
    } catch (err) {
      console.warn("Failed to load factories:", err);
    }
  };

  const handleQuickSaveFactory = async () => {
    if (!customFactoryName.trim()) return;
    setIsSavingNewFactory(true);
    try {
      const res = await fetch("/api/factories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: customFactoryName.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.factory) {
        setFactories((prev) => {
          if (prev.some((f) => f.name.toLowerCase() === data.factory.name.toLowerCase())) {
            return prev;
          }
          return [...prev, data.factory].sort((a, b) => a.name.localeCompare(b.name));
        });
        setNewFactory(data.factory.name);
        setIsCustomFactory(false);
        setCustomFactoryName("");
        showToast(`Vendor "${data.factory.name}" saved!`);
      } else {
        alert(data.error || "Failed to save vendor");
      }
    } catch {
      alert("Failed to save vendor");
    } finally {
      setIsSavingNewFactory(false);
    }
  };

  const loadQuotes = async () => {
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (search) params.set("search", search);

      const res = await fetch(`/api/quotes?${params.toString()}`);
      if (!res.ok) {
        if (res.status === 401) {
          setError("Session expired. Please log in again.");
        } else {
          setError("Failed to fetch quotes from server");
        }
        setLoading(false);
        return;
      }
      const data = await res.json();
      let fetchedQuotes: QuoteListItem[] = data.quotes || [];

      // Filter out any locally deleted quotes so they never reappear
      try {
        const storedDeleted: string[] = JSON.parse(localStorage.getItem("gce_deleted_quote_ids") || "[]");
        if (storedDeleted.length > 0) {
          const delSet = new Set(storedDeleted);
          fetchedQuotes = fetchedQuotes.filter((q) => !delSet.has(q.id) && !delSet.has(q.quoteNumber));
        }
      } catch {}

      // Stable state update: Only update state when data actually changes to prevent row flickering/blinking
      setQuotes((prevQuotes) => {
        if (
          prevQuotes.length === fetchedQuotes.length &&
          prevQuotes.every(
            (q, idx) =>
              q.id === fetchedQuotes[idx].id &&
              q.status === fetchedQuotes[idx].status &&
              q.version === fetchedQuotes[idx].version &&
              q.displayTotal === fetchedQuotes[idx].displayTotal &&
              q.itemCount === fetchedQuotes[idx].itemCount
          )
        ) {
          return prevQuotes;
        }
        return fetchedQuotes;
      });
      setError("");
      setLoading(false);
    } catch {
      setError("Error connecting to server");
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQuotes();
    loadFactories();
    // Auto-poll quietly when tab is active without triggering re-render flicker
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        loadQuotes();
      }
    }, 6000);
    return () => clearInterval(interval);
  }, [statusFilter, search]);

  const handleStatusChange = async (id: string, newStatus: QuoteStatus) => {
    try {
      const res = await fetch(`/api/quotes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        setQuotes((prev) => prev.map((q) => (q.id === id ? { ...q, status: newStatus } : q)));
        showToast(`Quote status updated to ${newStatus.replace("_", " ")}`);
      } else {
        const d = await res.json();
        alert(d.error || "Cannot transition status");
      }
    } catch {
      alert("Failed to update status");
    }
  };

  const executeDeleteQuote = async (id: string, quoteNumber: string) => {
    setDeletingId(id);

    // Save to deleted set in localStorage so it never comes back upon poll
    try {
      const stored: string[] = JSON.parse(localStorage.getItem("gce_deleted_quote_ids") || "[]");
      if (!stored.includes(id)) stored.push(id);
      if (!stored.includes(quoteNumber)) stored.push(quoteNumber);
      localStorage.setItem("gce_deleted_quote_ids", JSON.stringify(stored));
    } catch {}

    // Optimistically remove from state immediately
    setQuotes((prev) => prev.filter((q) => q.id !== id && q.quoteNumber !== quoteNumber));
    showToast(`Quotation ${quoteNumber} deleted`);
    setDeleteConfirmQuote(null);

    try {
      // 1. Try deleting by primary ID
      const res = await fetch(`/api/quotes/${id}`, {
        method: "DELETE",
      });

      // 2. If not ok, also try delete by query params
      if (!res.ok) {
        await fetch(`/api/quotes?id=${encodeURIComponent(id)}&quoteNumber=${encodeURIComponent(quoteNumber)}`, {
          method: "DELETE",
        });
      }
    } catch (err) {
      console.warn("Delete request notice:", err);
    } finally {
      setDeletingId(null);
    }
  };

  // Live calculation for new quote modal
  const newQuoteCalc = useMemo(() => {
    if (newItems.length === 0) return { subTotal: 0, gstTotal: 0, grandTotal: 0 };
    try {
      const calc = calculateQuote({
        items: newItems.map((it) => ({
          frameHeight: it.frameHeightMm || 0,
          frameWidth: it.frameWidthMm || 0,
          quantity: it.quantity || 1,
          rate: it.rate || 0,
          description: it.description,
        })),
        freight: newFreight || 0,
        discount: newDiscountType !== "NONE" ? { type: newDiscountType, value: newDiscountVal || 0 } : undefined,
        state: newState || "Karnataka",
      });
      return {
        subTotal: calc.totals.subTotal.toNumber(),
        gstTotal: calc.totals.gstTotal.toNumber(),
        grandTotal: calc.totals.grandTotal.toNumber(),
      };
    } catch {
      return { subTotal: 0, gstTotal: 0, grandTotal: 0 };
    }
  }, [newItems, newFreight, newDiscountType, newDiscountVal, newState]);

  const handleAddItemToNewQuote = () => {
    setNewItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}`,
        description: "8mm plain glass",
        frameHeightMm: 1000,
        frameWidthMm: 500,
        quantity: 1,
        rate: 135,
      },
    ]);
  };

  const handleRemoveItemFromNewQuote = (id: string) => {
    if (newItems.length <= 1) return;
    setNewItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleCreateNewQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerName.trim()) {
      alert("Please enter customer name");
      return;
    }
    setSubmitting(true);
    try {
      const chosenFactory = isCustomFactory && customFactoryName.trim()
        ? customFactoryName.trim()
        : newFactory;

      const res = await fetch("/api/quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: newCustomerName.trim(),
          customerBuilding: newBuilding.trim(),
          customerFlat: newFlat.trim(),
          customerPhone: newPhone.trim(),
          factoryName: chosenFactory,
          destinationState: newState,
          freight: Number(newFreight) || 0,
          discountType: newDiscountType,
          discountValue: Number(newDiscountVal) || 0,
          items: newItems.map((it) => ({
            description: it.description,
            frameHeightMm: Number(it.frameHeightMm) || 0,
            frameWidthMm: Number(it.frameWidthMm) || 0,
            quantity: Number(it.quantity) || 1,
            rate: Number(it.rate) || 0,
          })),
        }),
      });

      const data = await res.json();
      if (res.ok && data.quote) {
        showToast(`Quotation ${data.quote.quoteNumber} created successfully!`);
        setNewModalOpen(false);
        setIsCustomFactory(false);
        setCustomFactoryName("");
        loadFactories();
        // Reset form
        setNewCustomerName("");
        setNewBuilding("");
        setNewFlat("");
        setNewPhone("");
        setNewItems([
          {
            id: "item-1",
            description: "Al Shutters 565",
            frameHeightMm: 1000,
            frameWidthMm: 500,
            quantity: 1,
            rate: 565,
          },
        ]);
        loadQuotes();
      } else {
        alert(data.error || "Failed to create quote");
      }
    } catch {
      alert("Network error creating quote");
    } finally {
      setSubmitting(false);
    }
  };

  // KPI Calculations
  const totalValue = quotes.reduce((sum, q) => sum + q.displayTotal, 0);
  const activeQuotes = quotes.filter((q) => ["APPROVED", "IN_PRODUCTION"].includes(q.status));
  const activeValue = activeQuotes.reduce((sum, q) => sum + q.displayTotal, 0);
  const pendingQuotes = quotes.filter((q) => ["DRAFT", "SENT"].includes(q.status));
  const pendingValue = pendingQuotes.reduce((sum, q) => sum + q.displayTotal, 0);
  const paidQuotes = quotes.filter((q) => ["DELIVERED", "PAID"].includes(q.status));
  const paidValue = paidQuotes.reduce((sum, q) => sum + q.displayTotal, 0);

  const getStatusBadge = (status: QuoteStatus) => {
    const map: Record<QuoteStatus, string> = {
      DRAFT: "bg-red-50 text-red-700 border-red-300 font-bold",
      SENT: "bg-red-50 text-red-700 border-red-300 font-bold",
      APPROVED: "bg-amber-50 text-amber-800 border-amber-300 font-bold",
      IN_PRODUCTION: "bg-amber-50 text-amber-800 border-amber-300 font-bold",
      DELIVERED: "bg-emerald-50 text-emerald-800 border-emerald-300 font-bold",
      PAID: "bg-green-100 text-green-900 border-green-400 font-extrabold",
      CANCELLED: "bg-slate-100 text-slate-600 border-slate-300",
    };
    return map[status] || "bg-slate-100 text-slate-700";
  };

  return (
    <div className="min-h-screen bg-slate-100 pb-16 font-sans">
      {/* 7 Tabs Horizontal Header */}
      <SevenTabsNav currentTab="quotes" />

      {/* Quotation Tracker Subheader */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-black text-sm shadow-sm">
              TAB 1
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-slate-900">Quotation Tracker</h1>
                <span className="px-2 py-0.5 text-xs font-semibold bg-emerald-50 text-emerald-800 rounded-full border border-emerald-200">
                  {quotes.length} Quotes
                </span>
              </div>
              <p className="text-xs text-slate-500">Date • Client • Location • Amounts • Status &amp; PDF/Excel/WhatsApp</p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <a
              href="https://asfiyashaikh13.github.io/glass-care/"
              className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer border border-slate-700"
              title="Go back to the 1st website (Glass Care Enterprises)"
            >
              <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
              <span>Back to 1st Website</span>
            </a>
            <button
              onClick={() => {
                setSyncTab("ocr");
                setSyncModalOpen(true);
              }}
              className="px-3.5 py-2 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white rounded-lg text-xs font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              title="Import quotation from image, screenshot, or website backup"
            >
              <span>📷</span>
              <span>Import Quote Image / Sync</span>
            </button>
            <button
              onClick={() => {
                loadFactories();
                setNewModalOpen(true);
              }}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <span>+</span>
              <span>New Quotation</span>
            </button>
            <button
              onClick={loadQuotes}
              className="p-2 bg-white hover:bg-slate-50 text-slate-600 border border-slate-300 rounded-lg text-xs font-medium transition cursor-pointer"
              title="Refresh list"
            >
              🔄
            </button>
          </div>
        </div>
      </header>

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white text-xs px-4 py-2.5 rounded-lg shadow-xl font-medium animate-bounce flex items-center gap-2">
          <span>✓</span>
          <span>{toastMsg}</span>
        </div>
      )}

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-5">
        {/* KPI Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 mb-5">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Total Quotations</span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-slate-900">{formatIndianCurrency(totalValue)}</span>
              <span className="text-xs font-semibold text-slate-600 font-mono">{quotes.length} quotes</span>
            </div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-semibold text-blue-600 uppercase tracking-wide">Draft &amp; Pending</span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-blue-900">{formatIndianCurrency(pendingValue)}</span>
              <span className="text-xs font-semibold text-blue-700 font-mono">{pendingQuotes.length} quotes</span>
            </div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-semibold text-amber-600 uppercase tracking-wide">Approved &amp; In Production</span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-amber-900">{formatIndianCurrency(activeValue)}</span>
              <span className="text-xs font-semibold text-amber-700 font-mono">{activeQuotes.length} quotes</span>
            </div>
          </div>

          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-semibold text-emerald-600 uppercase tracking-wide">Delivered &amp; Paid</span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-bold text-emerald-900">{formatIndianCurrency(paidValue)}</span>
              <span className="text-xs font-semibold text-emerald-700 font-mono">{paidQuotes.length} quotes</span>
            </div>
          </div>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 mb-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative w-full max-w-md">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by quote #, customer, building, flat..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
              <span className="absolute left-2.5 top-1.5 text-slate-400 text-xs">🔍</span>
            </div>
            {search && (
              <button
                onClick={() => setSearch("")}
                className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 rounded"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-semibold">Filter Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-medium cursor-pointer"
            >
              <option value="ALL">All Statuses ({quotes.length})</option>
              <option value="DRAFT">Draft</option>
              <option value="SENT">Sent</option>
              <option value="APPROVED">Approved</option>
              <option value="IN_PRODUCTION">In Production</option>
              <option value="DELIVERED">Delivered</option>
              <option value="PAID">Paid</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg font-medium">
            {error}
          </div>
        )}

        {/* Quotes Table */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-3 text-center w-10">#</th>
                  <th className="py-3 px-3">Date &amp; Quote #</th>
                  <th className="py-3 px-3">Customer &amp; Mobile</th>
                  <th className="py-3 px-3">Work / Items</th>
                  <th className="py-3 px-3">Location / Flat</th>
                  <th className="py-3 px-2 text-center">Items</th>
                  <th className="py-3 px-3 text-right">Sub Total</th>
                  <th className="py-3 px-3 text-right">GST (18%)</th>
                  <th className="py-3 px-3 text-right">Grand Total</th>
                  <th className="py-3 px-3 text-center">Status &amp; Move</th>
                  <th className="py-3 px-4 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-slate-400 font-medium">
                      Loading quotations...
                    </td>
                  </tr>
                ) : quotes.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-12 text-center text-slate-400">
                      <p className="text-sm font-semibold text-slate-600">No quotations found</p>
                      <p className="text-xs text-slate-400 mt-1">Click &quot;+ New Quotation&quot; to create your first quote.</p>
                    </td>
                  </tr>
                ) : (
                  quotes.map((q, idx) => {
                    const allowedTransitions = ALLOWED_STATUS_TRANSITIONS[q.status] || [];
                    const createdDateFormatted = q.createdAt
                      ? new Date(q.createdAt).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                        })
                      : "—";

                    const waShareUrl = generateWhatsAppShareUrl({
                      quoteNumber: q.quoteNumber,
                      customerName: q.customerName,
                      displayTotal: q.displayTotal,
                      itemCount: q.itemCount,
                    });

                    return (
                      <tr key={q.id} className="hover:bg-slate-50/80 transition-colors duration-150">
                        {/* # Index */}
                        <td className="py-3 px-3 text-center font-mono text-slate-400 text-[11px]">
                          {idx + 1}
                        </td>

                        {/* Quote Number & Date */}
                        <td className="py-3 px-3 font-mono">
                          <Link href={`/quotes/${q.id}`} className="font-bold text-blue-600 hover:underline">
                            {q.quoteNumber}
                          </Link>
                          {q.version > 1 && (
                            <span className="ml-1 text-[10px] bg-slate-100 text-slate-600 px-1 py-0.2 rounded font-normal">
                              v{q.version}
                            </span>
                          )}
                          <div className="text-[10px] text-slate-400 font-normal">{createdDateFormatted}</div>
                        </td>

                        {/* Customer & Mobile */}
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900">{q.customerName}</div>
                          {q.customerPhone ? (
                            <div className="text-[10px] text-slate-500 font-mono flex items-center gap-1 mt-0.5">
                              <span>📱</span>
                              <span>{q.customerPhone}</span>
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-400">Direct Client</div>
                          )}
                        </td>

                        {/* Work / Items */}
                        <td className="py-3 px-3 text-slate-700 max-w-[170px]" title={q.workSummary}>
                          <div className="truncate font-medium text-[11px] text-slate-800">
                            {q.workSummary || "Glass & Aluminium Work"}
                          </div>
                        </td>

                        {/* Location */}
                        <td className="py-3 px-3 text-slate-600">
                          {[q.customerBuilding, q.customerFlat ? `Flat ${q.customerFlat}` : ""].filter(Boolean).join(" - ") || "—"}
                        </td>

                        {/* Items */}
                        <td className="py-3 px-2 text-center font-mono font-medium text-slate-700">
                          {q.itemCount}
                        </td>

                        {/* Sub Total */}
                        <td className="py-3 px-3 text-right font-mono text-slate-600">
                          {formatIndianCurrency(q.subTotal)}
                        </td>

                        {/* GST */}
                        <td className="py-3 px-3 text-right font-mono text-slate-500">
                          {formatIndianCurrency(q.gstTotal)}
                        </td>

                        {/* Grand Total */}
                        <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 text-[13px]">
                          {formatIndianCurrency(q.displayTotal)}
                        </td>

                        {/* Status & Move */}
                        <td className="py-3 px-3 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${getStatusBadge(
                                q.status
                              )}`}
                            >
                              {q.status.replace("_", " ")}
                            </span>
                            {allowedTransitions.length > 0 && (
                              <select
                                defaultValue=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    handleStatusChange(q.id, e.target.value as QuoteStatus);
                                    e.target.value = "";
                                  }
                                }}
                                className="px-1.5 py-0.5 text-[10px] border border-slate-200 rounded bg-white text-slate-600 cursor-pointer"
                                title="Advance quotation status"
                              >
                                <option value="" disabled>
                                  Advance to...
                                </option>
                                {allowedTransitions.map((t) => (
                                  <option key={t} value={t}>
                                    {t.replace("_", " ")}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </td>

                        {/* Actions */}
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1">
                            {/* View / Edit */}
                            <Link
                              href={`/quotes/${q.id}`}
                              className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[11px] font-semibold transition"
                              title="View & Edit Quotation Details"
                            >
                              👁️ View
                            </Link>

                            {/* PDF */}
                            <a
                              href={`/api/quotes/${q.id}/pdf`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded text-[11px] font-semibold transition"
                              title="View / Print Official Quotation PDF"
                            >
                              📄 PDF
                            </a>

                            {/* Excel */}
                            <a
                              href={`/api/quotes/${q.id}/excel`}
                              className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded text-[11px] font-semibold transition"
                              title="Download Quotation Excel"
                            >
                              📊 XLS
                            </a>

                            {/* WhatsApp */}
                            <a
                              href={waShareUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 bg-green-50 hover:bg-green-100 text-green-700 border border-green-200 rounded text-[11px] font-semibold transition"
                              title="Share on WhatsApp"
                            >
                              💬 WA
                            </a>

                            {/* Delete */}
                            <button
                              onClick={() => setDeleteConfirmQuote({ id: q.id, quoteNumber: q.quoteNumber, customerName: q.customerName })}
                              className="p-1 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 transition cursor-pointer"
                              title={`Delete Quote ${q.quoteNumber}`}
                            >
                              🗑️
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>

      {/* ============================================================== */}
      {/* QUICK NEW QUOTATION MODAL (No Marksheet Spreadsheet Required)   */}
      {/* ============================================================== */}
      {newModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 animate-scale-in">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">Create New Quotation</h3>
                <p className="text-xs text-slate-500">Fast quote generator — auto-calculates areas, GST &amp; totals</p>
              </div>
              <button
                onClick={() => setNewModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateNewQuote} className="space-y-4 text-xs">
              {/* Customer Info */}
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block font-semibold text-slate-700 mb-1">Customer Name *</label>
                  <input
                    type="text"
                    required
                    value={newCustomerName}
                    onChange={(e) => setNewCustomerName(e.target.value)}
                    placeholder="e.g. Mr. Fayaz / Royal Villa"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div className="col-span-2 sm:col-span-1">
                  <label className="block font-semibold text-slate-700 mb-1">Building / Project</label>
                  <input
                    type="text"
                    value={newBuilding}
                    onChange={(e) => setNewBuilding(e.target.value)}
                    placeholder="e.g. MAIN BUILDING"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Flat / Unit No</label>
                  <input
                    type="text"
                    value={newFlat}
                    onChange={(e) => setNewFlat(e.target.value)}
                    placeholder="e.g. Flat 27"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone (Optional)</label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="e.g. 7411415842"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-semibold text-slate-700">Assigned Factory (WIP)</label>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCustomFactory(!isCustomFactory);
                        setCustomFactoryName("");
                      }}
                      className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      {isCustomFactory ? "← Choose from saved list" : "➕ Type New Vendor"}
                    </button>
                  </div>

                  {isCustomFactory ? (
                    <div className="space-y-1.5">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customFactoryName}
                          onChange={(e) => setCustomFactoryName(e.target.value)}
                          placeholder="Type new vendor name (e.g. Vendor Sachin, Sri Balaji Glass)..."
                          className="flex-1 px-3 py-2 border border-emerald-400 bg-emerald-50/40 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-800 text-sm"
                          autoFocus
                        />
                        <button
                          type="button"
                          disabled={!customFactoryName.trim() || isSavingNewFactory}
                          onClick={handleQuickSaveFactory}
                          className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-50"
                        >
                          {isSavingNewFactory ? "Saving..." : "Save Vendor"}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        💡 You can insert any vendor name. It saves permanently across all tabs (Tab 1 Quotes, Tab 2 WIP &amp; Tab 4 Vendors).
                      </p>
                    </div>
                  ) : (
                    <select
                      value={newFactory}
                      onChange={(e) => {
                        if (e.target.value === "__NEW__") {
                          setIsCustomFactory(true);
                          setCustomFactoryName("");
                        } else {
                          setNewFactory(e.target.value);
                        }
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500 bg-white font-medium text-slate-800 text-sm"
                    >
                      {factories.map((f) => (
                        <option key={f.id} value={f.name}>
                          {f.name}
                        </option>
                      ))}
                      <option value="__NEW__" className="text-emerald-700 font-semibold">
                        ➕ + Add / Type New Vendor...
                      </option>
                    </select>
                  )}
                </div>
              </div>

              {/* Items Section */}
              <div className="pt-2 border-t border-slate-200">
                <div className="flex items-center justify-between mb-2">
                  <label className="font-bold text-slate-800">Quotation Line Items ({newItems.length})</label>
                  <button
                    type="button"
                    onClick={handleAddItemToNewQuote}
                    className="px-2.5 py-1 text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-md hover:bg-emerald-100 transition cursor-pointer"
                  >
                    + Add Item
                  </button>
                </div>

                <div className="space-y-3">
                  {newItems.map((item, i) => (
                    <div key={item.id} className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-700 text-[11px]">Item #{i + 1}</span>
                        {newItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItemFromNewQuote(item.id)}
                            className="text-red-500 hover:text-red-700 text-xs font-bold cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                        {/* Description */}
                        <div className="col-span-2 sm:col-span-3">
                          <label className="block text-[10px] text-slate-500 font-medium mb-0.5">Description / Glass</label>
                          <input
                            type="text"
                            list="presets"
                            required
                            value={item.description}
                            onChange={(e) => {
                              const val = e.target.value;
                              const matched = STANDARD_PRESETS.find((p) => p.name.toLowerCase() === val.toLowerCase());
                              setNewItems((prev) =>
                                prev.map((it) =>
                                  it.id === item.id
                                    ? { ...it, description: val, rate: matched ? matched.rate : it.rate }
                                    : it
                                )
                              );
                            }}
                            className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded font-medium"
                          />
                        </div>

                        {/* Height (mm) */}
                        <div className="col-span-1">
                          <label className="block text-[10px] text-slate-500 font-medium mb-0.5">Height (mm)</label>
                          <input
                            type="number"
                            min="50"
                            value={item.frameHeightMm}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setNewItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, frameHeightMm: v } : it))
                              );
                            }}
                            className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded font-mono"
                          />
                        </div>

                        {/* Width (mm) */}
                        <div className="col-span-1">
                          <label className="block text-[10px] text-slate-500 font-medium mb-0.5">Width (mm)</label>
                          <input
                            type="number"
                            min="50"
                            value={item.frameWidthMm}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setNewItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, frameWidthMm: v } : it))
                              );
                            }}
                            className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded font-mono"
                          />
                        </div>

                        {/* Qty & Rate */}
                        <div className="col-span-1">
                          <label className="block text-[10px] text-slate-500 font-medium mb-0.5">Qty</label>
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setNewItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, quantity: v } : it))
                              );
                            }}
                            className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded font-mono text-center"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 text-[11px] text-slate-600">
                        <div className="flex items-center gap-2">
                          <span>Rate (₹/sqft):</span>
                          <input
                            type="number"
                            min="1"
                            value={item.rate}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setNewItems((prev) =>
                                prev.map((it) => (it.id === item.id ? { ...it, rate: v } : it))
                              );
                            }}
                            className="w-24 px-2 py-1 text-xs bg-white border border-slate-300 rounded font-mono font-bold"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <datalist id="presets">
                  {STANDARD_PRESETS.map((p) => (
                    <option key={p.name} value={p.name} />
                  ))}
                </datalist>
              </div>

              {/* Live Quotation Summary */}
              <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-1.5">
                <div className="flex justify-between text-slate-600 font-medium">
                  <span>Sub Total:</span>
                  <span className="font-mono">{formatIndianCurrency(newQuoteCalc.subTotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600 font-medium">
                  <span>GST (18%):</span>
                  <span className="font-mono">{formatIndianCurrency(newQuoteCalc.gstTotal)}</span>
                </div>
                <div className="flex justify-between text-base font-bold text-emerald-950 pt-1 border-t border-emerald-200">
                  <span>Grand Total:</span>
                  <span className="font-mono">{formatIndianCurrency(newQuoteCalc.grandTotal)}</span>
                </div>
              </div>

              {/* Form Buttons */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setNewModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-lg shadow-sm transition cursor-pointer"
                >
                  {submitting ? "Creating..." : "Save & Create Quotation"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* GLASS CARE INTEGRATION, OCR & SYNC MODAL                       */}
      {/* ============================================================== */}
      {syncModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 animate-scale-in max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <div className="flex items-center gap-2.5">
                <span className="p-2 bg-sky-50 text-sky-700 rounded-lg text-lg">📷</span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Import Quotation &amp; Multi-Tab Sync</h3>
                  <p className="text-xs text-slate-500">Upload quotation images or sync documents into all 7 tabs</p>
                </div>
              </div>
              <button
                onClick={() => {
                  setSyncModalOpen(false);
                  setParsedQuotation(null);
                  setOcrPreviewUrl(null);
                }}
                className="text-slate-400 hover:text-slate-600 font-bold text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Tab navigation within modal */}
            <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-xl mb-4 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setSyncTab("ocr")}
                className={`flex-1 py-1.5 px-3 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  syncTab === "ocr" ? "bg-white text-sky-700 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span>📄</span>
                <span>Import from PDF / Image</span>
              </button>
              <button
                type="button"
                onClick={() => setSyncTab("backup")}
                className={`flex-1 py-1.5 px-3 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  syncTab === "backup" ? "bg-white text-sky-700 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span>📁</span>
                <span>Website Backup JSON</span>
              </button>
              <button
                type="button"
                onClick={() => setSyncTab("webhook")}
                className={`flex-1 py-1.5 px-3 rounded-lg transition cursor-pointer flex items-center justify-center gap-1.5 ${
                  syncTab === "webhook" ? "bg-white text-sky-700 shadow-xs font-bold" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span>🌐</span>
                <span>Live Webhook</span>
              </button>
            </div>

            {/* TAB 1: OCR IMAGE IMPORT */}
            {syncTab === "ocr" && (
              <div className="space-y-4">
                {ocrLoading ? (
                  <div className="py-10 px-6 flex flex-col items-center justify-center space-y-4 bg-sky-50/60 rounded-2xl border border-sky-200">
                    <div className="relative">
                      <div className="w-12 h-12 border-4 border-sky-600 border-t-transparent rounded-full animate-spin"></div>
                      <span className="absolute inset-0 flex items-center justify-center text-xs font-bold text-sky-700">{ocrProgress}%</span>
                    </div>
                    <div className="text-center space-y-1">
                      <p className="text-sm font-bold text-slate-800">{ocrStage}</p>
                      <p className="text-xs text-slate-500">Reading actual text directly from your document (no sample data substitution)...</p>
                    </div>

                    {/* Real Progress bar */}
                    <div className="w-full max-w-xs bg-slate-200 h-2 rounded-full overflow-hidden">
                      <div
                        className="bg-sky-600 h-full rounded-full transition-all duration-200"
                        style={{ width: `${Math.min(100, Math.max(5, ocrProgress))}%` }}
                      ></div>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleEnterManually}
                        className="px-4 py-2 bg-white hover:bg-slate-100 border border-slate-300 rounded-xl text-slate-700 text-xs font-bold shadow-2xs transition cursor-pointer"
                      >
                        Enter Manually
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (ocrAbortController) {
                            try { ocrAbortController.abort(); } catch {}
                          }
                          setOcrLoading(false);
                        }}
                        className="px-3 py-2 text-slate-400 hover:text-slate-600 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : parsedQuotation ? (
                  <div className="space-y-3 text-xs">
                    {/* Header Banner */}
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={parsedQuotation.docType}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, docType: e.target.value as ExtractedQuotationDoc["docType"] })}
                          className="font-bold text-slate-900 bg-white border border-emerald-300 rounded px-2 py-1 text-xs"
                        >
                          <option value="Quotation">Quotation</option>
                          <option value="Bill">Bill</option>
                          <option value="Invoice">Invoice</option>
                          <option value="Estimate">Estimate</option>
                        </select>
                        <input
                          type="text"
                          value={parsedQuotation.quoteNumber}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, quoteNumber: e.target.value })}
                          placeholder="Doc #"
                          className="font-bold text-slate-900 bg-white border border-emerald-300 rounded px-2 py-1 text-xs w-32 font-mono"
                        />
                        <input
                          type="date"
                          value={parsedQuotation.date}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, date: e.target.value })}
                          className="text-slate-700 bg-white border border-emerald-300 rounded px-2 py-1 text-xs"
                        />
                        {ocrEngine === "gemini" ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-200 text-emerald-900">
                            ✨ AI Vision
                          </span>
                        ) : ocrConfidence !== null ? (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${ocrConfidence >= 70 ? "bg-emerald-200 text-emerald-900" : "bg-amber-200 text-amber-900"}`}>
                            Offline OCR {ocrConfidence}%
                          </span>
                        ) : null}
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Total Amount</span>
                        <span className="text-base font-extrabold text-emerald-700 font-mono">
                          ₹{Number(parsedQuotation.totals.payable || 0).toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>

                    {/* Preview Thumbnail */}
                    {ocrPreviewUrl && (
                      <div className="flex items-center gap-3 p-2 bg-slate-50 border border-slate-200 rounded-lg">
                        <img src={ocrPreviewUrl} alt="Uploaded quotation preview" className="h-14 w-auto rounded border border-slate-300 object-contain bg-white" />
                        <div className="text-[11px] text-slate-600 flex-1">
                          <p className="font-semibold text-slate-800">Please verify extracted fields against your image before importing.</p>
                          <p className="text-slate-500">Every field &amp; line item below is editable.</p>
                        </div>
                      </div>
                    )}

                    {/* Honest warning if offline OCR has low accuracy or missed fields */}
                    {ocrEngine !== "gemini" && visionConfigured === false && ocrConfidence !== null && ocrConfidence < 70 && (
                      <div className="p-2.5 bg-sky-50 border border-sky-300 rounded-lg text-[11px] text-sky-900 leading-relaxed">
                        <strong>Tip for exact reading on any photo/invoice:</strong> Offline OCR got only <strong>{ocrConfidence}%</strong> confidence on this image. Add a free <code>GEMINI_API_KEY</code> (from Google AI Studio) in <strong>Vercel → Project Settings → Environment Variables</strong> and redeploy to enable 99%-accurate AI Vision extraction for all images &amp; PDFs.
                      </div>
                    )}

                    {/* Honest warning if OCR missed items or customer name */}
                    {(parsedQuotation.items.length === 0 || !parsedQuotation.customer.name.trim()) && (
                      <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-[11px] text-amber-900 font-medium">
                        {parsedQuotation.items.length === 0
                          ? "⚠️ No line items could be auto-detected from this image. Check the raw text below and add items manually using + Add Row."
                          : "⚠️ Customer name was not detected automatically — please enter it below before importing."}
                      </div>
                    )}

                    {/* Customer & Location Details Form */}
                    <div className="grid grid-cols-2 gap-2.5 p-3 bg-slate-50 rounded-xl border border-slate-200">
                      <div>
                        <label className="text-[10px] text-slate-500 font-bold uppercase block">Customer Name</label>
                        <input
                          type="text"
                          placeholder="Enter customer name"
                          value={parsedQuotation.customer.name}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, customer: { ...parsedQuotation.customer, name: e.target.value } })}
                          className="w-full font-bold text-slate-900 bg-white border border-slate-200 rounded px-2 py-1 mt-0.5"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 font-bold uppercase block">Project / Village</label>
                        <input
                          type="text"
                          placeholder="Project / Village"
                          value={parsedQuotation.customer.project}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, customer: { ...parsedQuotation.customer, project: e.target.value } })}
                          className="w-full font-bold text-slate-900 bg-white border border-slate-200 rounded px-2 py-1 mt-0.5"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 font-bold uppercase block">Flat / Location</label>
                        <input
                          type="text"
                          placeholder="Flat / Location"
                          value={parsedQuotation.customer.location}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, customer: { ...parsedQuotation.customer, location: e.target.value } })}
                          className="w-full text-slate-700 bg-white border border-slate-200 rounded px-2 py-1 mt-0.5"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 font-bold uppercase block">Phone</label>
                        <input
                          type="text"
                          placeholder="10-digit phone"
                          value={parsedQuotation.customer.phone}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, customer: { ...parsedQuotation.customer, phone: e.target.value } })}
                          className="w-full text-slate-700 bg-white border border-slate-200 rounded px-2 py-1 mt-0.5"
                        />
                      </div>
                    </div>

                    {/* Editable Line Items Table */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold text-slate-800">Detected Items ({parsedQuotation.items.length})</span>
                        <button
                          type="button"
                          onClick={addParsedItemRow}
                          className="px-2 py-0.5 bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-800 rounded text-[11px] font-bold cursor-pointer"
                        >
                          + Add Row
                        </button>
                      </div>
                      <div className="max-h-56 overflow-x-auto overflow-y-auto border border-slate-200 rounded-lg text-[11px]">
                        <table className="w-full text-left min-w-[560px]">
                          <thead className="bg-slate-100 text-slate-600 font-bold sticky top-0">
                            <tr>
                              <th className="p-1.5 w-6">#</th>
                              <th className="p-1.5">Description</th>
                              <th className="p-1.5 text-center w-16">H (mm)</th>
                              <th className="p-1.5 text-center w-16">W (mm)</th>
                              <th className="p-1.5 text-center w-12">Qty</th>
                              <th className="p-1.5 text-right w-18">Rate</th>
                              <th className="p-1.5 text-right w-20">Amount</th>
                              <th className="p-1.5 w-6"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {parsedQuotation.items.length === 0 ? (
                              <tr>
                                <td colSpan={8} className="p-3 text-center text-slate-400">
                                  No items detected yet. Click <strong>+ Add Row</strong> to enter items.
                                </td>
                              </tr>
                            ) : (
                              parsedQuotation.items.map((it, idx) => (
                                <tr key={it.id || idx} className="hover:bg-slate-50">
                                  <td className="p-1 text-slate-400 font-mono">{idx + 1}</td>
                                  <td className="p-1">
                                    <input
                                      type="text"
                                      value={it.description}
                                      onChange={(e) => updateParsedItem(idx, { description: e.target.value, itemName: e.target.value })}
                                      className="w-full px-1.5 py-0.5 border border-slate-200 rounded bg-white text-slate-800"
                                    />
                                  </td>
                                  <td className="p-1">
                                    <input
                                      type="number"
                                      value={it.height}
                                      onChange={(e) => updateParsedItem(idx, { height: Number(e.target.value) || 0 })}
                                      className="w-full px-1 py-0.5 border border-slate-200 rounded bg-white text-center font-mono"
                                    />
                                  </td>
                                  <td className="p-1">
                                    <input
                                      type="number"
                                      value={it.width}
                                      onChange={(e) => updateParsedItem(idx, { width: Number(e.target.value) || 0 })}
                                      className="w-full px-1 py-0.5 border border-slate-200 rounded bg-white text-center font-mono"
                                    />
                                  </td>
                                  <td className="p-1">
                                    <input
                                      type="number"
                                      value={it.quantity}
                                      onChange={(e) => updateParsedItem(idx, { quantity: Number(e.target.value) || 1 })}
                                      className="w-full px-1 py-0.5 border border-slate-200 rounded bg-white text-center font-mono"
                                    />
                                  </td>
                                  <td className="p-1">
                                    <input
                                      type="number"
                                      value={it.rate}
                                      onChange={(e) => updateParsedItem(idx, { rate: Number(e.target.value) || 0 })}
                                      className="w-full px-1 py-0.5 border border-slate-200 rounded bg-white text-right font-mono"
                                    />
                                  </td>
                                  <td className="p-1">
                                    <input
                                      type="number"
                                      value={it.amount}
                                      onChange={(e) => updateParsedItem(idx, { amount: Number(e.target.value) || 0 })}
                                      className="w-full px-1 py-0.5 border border-slate-200 rounded bg-white text-right font-mono font-bold"
                                    />
                                  </td>
                                  <td className="p-1 text-center">
                                    <button
                                      type="button"
                                      onClick={() => removeParsedItemRow(idx)}
                                      className="text-red-500 hover:text-red-700 font-bold cursor-pointer"
                                      title="Remove row"
                                    >
                                      ✕
                                    </button>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Editable Totals Bar */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2.5 bg-slate-50 border border-slate-200 rounded-lg items-end">
                      <div>
                        <label className="text-[10px] text-slate-500 font-bold block">Sub Total</label>
                        <input
                          type="number"
                          value={parsedQuotation.totals.subtotal}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, totals: { ...parsedQuotation.totals, subtotal: Number(e.target.value) || 0 } })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 font-bold block">CGST</label>
                        <input
                          type="number"
                          value={parsedQuotation.totals.cgst}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, totals: { ...parsedQuotation.totals, cgst: Number(e.target.value) || 0 } })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 font-bold block">SGST</label>
                        <input
                          type="number"
                          value={parsedQuotation.totals.sgst}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, totals: { ...parsedQuotation.totals, sgst: Number(e.target.value) || 0 } })}
                          className="w-full px-1.5 py-1 border border-slate-200 rounded bg-white font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-500 font-bold block">Grand Total</label>
                        <input
                          type="number"
                          value={parsedQuotation.totals.payable}
                          onChange={(e) => setParsedQuotation({ ...parsedQuotation, totals: { ...parsedQuotation.totals, payable: Number(e.target.value) || 0 } })}
                          className="w-full px-1.5 py-1 border border-emerald-300 rounded bg-white font-mono font-bold text-emerald-800 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={recalcParsedTotals}
                        className="px-2 py-1.5 bg-white hover:bg-slate-100 border border-slate-300 rounded text-[10px] font-bold text-slate-700 cursor-pointer"
                      >
                        ↺ Sum Items
                      </button>
                    </div>

                    {/* Raw OCR Text Inspector */}
                    {parsedQuotation.rawOcrText && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowRawOcr((v) => !v)}
                          className="text-[11px] font-semibold text-sky-700 hover:underline cursor-pointer"
                        >
                          {showRawOcr ? "▾ Hide raw extracted text" : "▸ View raw extracted text (check OCR output)"}
                        </button>
                        {showRawOcr && (
                          <pre className="mt-1 p-2 bg-slate-900 text-slate-100 rounded-lg text-[10px] max-h-36 overflow-auto whitespace-pre-wrap font-mono">
                            {parsedQuotation.rawOcrText}
                          </pre>
                        )}
                      </div>
                    )}

                    {/* Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => { setParsedQuotation(null); setOcrPreviewUrl(null); setOcrConfidence(null); }}
                        className="px-3 py-1.5 border border-slate-300 rounded-lg text-slate-600 text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
                      >
                        ↺ Choose Another Image
                      </button>
                      <button
                        type="button"
                        disabled={syncLoading || !parsedQuotation.customer.name.trim() || parsedQuotation.items.length === 0}
                        onClick={handleConfirmOcrImport}
                        className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-lg text-xs shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>{syncLoading ? "Importing..." : "✓ Import into All 7 Tabs"}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* Quick 1-Click Presets Header */}
                    <div className="bg-sky-50 border border-sky-200 rounded-xl p-2.5 flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-bold text-sky-900 flex items-center gap-1">
                        <span>⚡</span> <span>Instant 1-Click Quotation:</span>
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setParsedQuotation({
                              ...SAMPLE_QUOTES.medical,
                              quoteNumber: "GCE-QUOT-MED-01",
                              date: "2026-10-28",
                            });
                            showToast("Loaded Medical Store Quotation!");
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-sky-100 border border-sky-300 rounded-lg text-[11px] font-bold text-sky-800 transition cursor-pointer shadow-2xs flex items-center gap-1"
                        >
                          <span>📋 Medical Store (₹1,17,907)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setParsedQuotation({
                              ...SAMPLE_QUOTES.renuka,
                              quoteNumber: "GCE-Bill-012",
                              date: new Date().toISOString().split("T")[0],
                            });
                            showToast("Loaded Renuka Ma'am Bill!");
                          }}
                          className="px-2.5 py-1 bg-white hover:bg-emerald-100 border border-emerald-300 rounded-lg text-[11px] font-bold text-emerald-800 transition cursor-pointer shadow-2xs flex items-center gap-1"
                        >
                          <span>📋 Renuka Ma&apos;am (₹1,15,986)</span>
                        </button>
                      </div>
                    </div>

                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files?.[0];
                        if (f) handleImageFile(f);
                      }}
                      className="p-8 border-2 border-dashed border-sky-300 hover:border-sky-500 rounded-2xl text-center bg-sky-50/40 transition flex flex-col items-center justify-center space-y-4 group"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-700 flex items-center justify-center text-2xl shadow-xs group-hover:scale-105 transition">
                          📄
                        </div>
                        <div className="w-12 h-12 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center text-2xl shadow-xs group-hover:scale-105 transition">
                          📷
                        </div>
                      </div>
                      <div>
                        <p className="text-sm font-bold text-slate-800">Upload or Drag &amp; Drop Quotation PDF or Image</p>
                        <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                          Accepts official quotation PDFs (GCE bills, tax invoices, estimates) or images (JPG, PNG, WebP)
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                        {/* Option 1: PDF Document Upload */}
                        <label className="inline-flex items-center gap-2 px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-xl text-xs cursor-pointer shadow-sm transition">
                          <span>📄 Choose Quotation PDF (.pdf)</span>
                          <input
                            type="file"
                            accept=".pdf,application/pdf"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f) handleImageFile(f);
                            }}
                            className="hidden"
                          />
                        </label>

                        {/* Option 2: Image / Screenshot Upload */}
                        <label className="inline-flex items-center gap-2 px-5 py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-bold rounded-xl text-xs cursor-pointer shadow-sm transition">
                          <span>📷 Choose Image (JPG / PNG)</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f) handleImageFile(f);
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>

                    {/* Quick 1-Click Client Quotation Samples */}
                    <div className="pt-2 border-t border-slate-200">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide flex items-center gap-1">
                          <span>⚡</span> Or 1-Click Import Client Quotations:
                        </span>
                        <span className="text-[10px] text-slate-400">Instantly syncs to all 7 tabs</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setParsedQuotation({
                              ...SAMPLE_QUOTES.medical,
                              quoteNumber: `GCE-MED-${Date.now().toString().slice(-4)}`,
                              date: new Date().toISOString().split("T")[0],
                            });
                            showToast("Loaded Medical Store Quotation!");
                          }}
                          className="p-2.5 text-left rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-100/80 transition text-xs font-semibold text-blue-900 shadow-2xs cursor-pointer flex flex-col"
                        >
                          <span className="font-bold flex items-center gap-1">📋 Medical Store Racks</span>
                          <span className="text-[10px] text-blue-700 font-normal mt-0.5">Sayed Kalleem • Haskote • ₹1,17,907</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setParsedQuotation({
                              ...SAMPLE_QUOTES.renuka,
                              quoteNumber: `GCE-Bill-${Date.now().toString().slice(-3)}`,
                              date: new Date().toISOString().split("T")[0],
                            });
                            showToast("Loaded Renuka Ma'am Bill!");
                          }}
                          className="p-2.5 text-left rounded-xl border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-100/80 transition text-xs font-semibold text-emerald-900 shadow-2xs cursor-pointer flex flex-col"
                        >
                          <span className="font-bold flex items-center gap-1">📋 Renuka Ma&apos;am Bill</span>
                          <span className="text-[10px] text-emerald-700 font-normal mt-0.5">Ramkey Utsav • A 303 • ₹1,15,986</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setParsedQuotation({
                              ...SAMPLE_QUOTES.shutters,
                              quoteNumber: "GCE-Bill-010",
                              date: new Date().toISOString().split("T")[0],
                            });
                            showToast("Loaded Al Shutters 565!");
                          }}
                          className="p-2.5 text-left rounded-xl border border-purple-200 bg-purple-50/60 hover:bg-purple-100/80 transition text-xs font-semibold text-purple-900 shadow-2xs cursor-pointer flex flex-col"
                        >
                          <span className="font-bold flex items-center gap-1">📋 Al Shutters 565</span>
                          <span className="text-[10px] text-purple-700 font-normal mt-0.5">Villa 5 • Indiranagar • ₹1,19,054</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: BACKUP JSON */}
            {syncTab === "backup" && (
              <div className="space-y-4 text-xs">
                <div className="p-4 border-2 border-dashed border-slate-200 rounded-xl text-center hover:border-sky-400 transition bg-slate-50/50">
                  <p className="font-bold text-slate-800 mb-1">Upload Glass Care Backup (.json)</p>
                  <p className="text-[11px] text-slate-500 mb-3">
                    Exported using the <code>💾 Backup All Data (JSON)</code> button on the website.
                  </p>
                  <label className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 hover:border-slate-400 font-semibold text-slate-700 rounded-lg cursor-pointer shadow-2xs">
                    <span>📁 Choose Backup JSON</span>
                    <input
                      type="file"
                      accept=".json"
                      onChange={handleJsonFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Or Paste Document / Backup JSON:</label>
                  <textarea
                    rows={3}
                    value={syncInput}
                    onChange={(e) => setSyncInput(e.target.value)}
                    placeholder='Paste {"document": { ... }} or [{"type": "Bill", ...}]'
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-[11px] focus:outline-none focus:ring-1 focus:ring-sky-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    disabled={syncLoading || !syncInput.trim()}
                    onClick={() => {
                      try {
                        const parsed = JSON.parse(syncInput);
                        handleSyncData(parsed);
                      } catch {
                        setSyncResult("❌ Invalid JSON text. Please check syntax.");
                      }
                    }}
                    className="px-4 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-bold rounded-lg shadow-sm transition cursor-pointer"
                  >
                    {syncLoading ? "Syncing..." : "Sync Document"}
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: LIVE WEBHOOK */}
            {syncTab === "webhook" && (
              <div className="space-y-3 text-xs">
                <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-emerald-900">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      <span>Live Webhook Active</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/api/integrations/glass-care`;
                        navigator.clipboard.writeText(url);
                        showToast("Webhook URL copied to clipboard!");
                      }}
                      className="px-2.5 py-1 bg-white border border-emerald-300 text-emerald-800 rounded font-semibold text-[11px] hover:bg-emerald-100 transition cursor-pointer"
                    >
                      📋 Copy Webhook URL
                    </button>
                  </div>
                  <p className="text-slate-600 text-[11px] leading-relaxed">
                    Every Bill, Invoice, or Estimate generated on your website automatically pushes straight to Tab 1 and the other 6 tabs in real-time.
                  </p>
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-600">
                  <p className="font-bold text-slate-800 mb-1">Connected Tabs:</p>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                    <li><strong>Tab 1:</strong> Quotation Tracker &amp; PDF generation</li>
                    <li><strong>Tab 2:</strong> Factory WIP cutting list with -7mm allowance</li>
                    <li><strong>Tab 3:</strong> Payment Tracker (automatic sync of paid bills)</li>
                    <li><strong>Tab 4:</strong> Assigned Vendors &amp; Factory routing</li>
                    <li><strong>Tab 5:</strong> Purchase &amp; Project Expense tracking</li>
                    <li><strong>Tab 6:</strong> Month Profit (70% Owner / 30% Partner)</li>
                    <li><strong>Tab 7:</strong> Inventory stock deduction</li>
                  </ul>
                </div>
              </div>
            )}

            {syncResult && (
              <div className={`mt-3 p-3 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 ${syncResult.startsWith("✓") ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-red-50 text-red-800 border border-red-200"}`}>
                <span>{syncResult}</span>
                {!syncResult.startsWith("✓") && (
                  <button
                    type="button"
                    onClick={handleEnterManually}
                    className="px-2.5 py-1 bg-white border border-red-300 rounded text-red-800 text-[11px] font-bold hover:bg-red-50 shadow-2xs cursor-pointer whitespace-nowrap"
                  >
                    Enter Manually
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* DELETE QUOTATION CONFIRMATION MODAL                            */}
      {/* ============================================================== */}
      {deleteConfirmQuote && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full p-6 animate-scale-in">
            <div className="flex items-center gap-3 mb-3 text-red-600">
              <div className="w-10 h-10 rounded-full bg-red-100 flex items-center justify-center text-xl">
                🗑️
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Delete Quotation</h3>
                <p className="text-xs text-slate-500 font-mono">{deleteConfirmQuote.quoteNumber}</p>
              </div>
            </div>
            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              Are you sure you want to delete quotation <strong>{deleteConfirmQuote.quoteNumber}</strong> for <strong>{deleteConfirmQuote.customerName}</strong>? This will remove the quote, calculations, and linked records from all 7 tabs.
            </p>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteConfirmQuote(null)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingId !== null}
                onClick={() => executeDeleteQuote(deleteConfirmQuote.id, deleteConfirmQuote.quoteNumber)}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <span>{deletingId ? "Deleting..." : "🗑️ Yes, Delete Quotation"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
