export interface ExtractedLineItem {
  id: string;
  category: string;
  itemName: string;
  description: string;
  height: number;
  width: number;
  thickness?: number;
  quantity: number;
  rate: number;
  amount: number;
  sqft?: number;
}

export interface ExtractedQuotationDoc {
  docType: "Bill" | "Invoice" | "Estimate" | "Quotation";
  quoteNumber: string;
  date: string;
  state: string;
  paymentMode: "Paid" | "Pending" | "In Progress";
  paidAmount: number;
  customer: {
    name: string;
    project: string;
    location: string;
    phone: string;
    gstin?: string;
  };
  items: ExtractedLineItem[];
  totals: {
    subtotal: number;
    cgst: number;
    sgst: number;
    igst: number;
    payable: number;
  };
  rawOcrText: string;
}

const GCE_OWN_GSTIN = "29BNYPN6916L1ZU";
const GCE_OWN_PHONES = new Set(["9045988552", "919045988552"]);

const STATE_CODE_MAP: Record<string, string> = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "36": "Telangana",
  "37": "Andhra Pradesh",
};

const KNOWN_STATES = [
  "Karnataka",
  "Tamil Nadu",
  "Telangana",
  "Andhra Pradesh",
  "Kerala",
  "Maharashtra",
  "Goa",
  "Gujarat",
  "Rajasthan",
  "Delhi",
  "Haryana",
  "Uttar Pradesh",
  "West Bengal",
  "Punjab",
  "Madhya Pradesh",
  "Bihar",
  "Odisha",
];

function parseNumericToken(raw: string): number {
  const cleaned = raw
    .replace(/^[₹]|^(?:Rs\.?|INR|Re|Ru)\s*/i, "")
    .replace(/,/g, "")
    .replace(/\s+/g, "");
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? val : 0;
}

function detectCategory(desc: string): string {
  const lower = desc.toLowerCase();
  if (/aluminium\s*door|folding\s*sliding/.test(lower)) return "Aluminium Door";
  if (/aluminium|shutter|\bal\b/.test(lower)) return "Aluminium";
  if (/mirror/.test(lower)) return "Mirror";
  if (/rack|shelf|display/.test(lower)) return "Racks";
  return "Glass";
}

function isHeaderOrFooterLine(line: string): boolean {
  const lower = line.toLowerCase();
  return (
    /^(?:s\.?\s*no\.?|sr\.?\s*no\.?|#|sl\.?\s*no\.?)\s*(?:description|item|particular)/i.test(lower) ||
    /^item\s+description\b/i.test(lower) ||
    /^description\s+(?:spec|size|qty|rate|amount)/i.test(lower) ||
    /^total\s+in\s+words/i.test(lower) ||
    /^terms\s*(?:&|and)\s*conditions/i.test(lower) ||
    /^sub\s*total\b/i.test(lower) ||
    /^grand\s*total\b/i.test(lower) ||
    /^total\s*[:.]?\s*(?:rs\.?|₹|inr)?\s*[\d,.]+/i.test(lower) ||
    /^balance\s*due\b/i.test(lower) ||
    /^payment\s*(?:status|made|mode)\b/i.test(lower) ||
    /^thanks\s+for\s+your\s+business/i.test(lower) ||
    /^authorized\s*sign/i.test(lower) ||
    /^cgst\b|^sgst\b|^igst\b|^taxable\b/i.test(lower) ||
    /^gstin\b/i.test(lower) ||
    /^frame\s+your\s+vision/i.test(lower) ||
    /glasscare\.enter|kogilu\s+main\s+road/i.test(lower)
  );
}

function normalizeRowPrefix(line: string, expectedNextRow: number): string {
  // Only map OCR glyph glitches at start of a line when they match the expected sequence
  if (expectedNextRow === 1 && /^[lI|!]\s+(?=[A-Za-z])/.test(line)) {
    return line.replace(/^[lI|!]\s+/, "1 ");
  }
  if (expectedNextRow === 5 && /^[S$s]\$?\s+(?=[A-Za-z])/.test(line)) {
    return line.replace(/^[S$s]\$?\s+/, "5 ");
  }
  if (expectedNextRow === 6 && /^[€G]\s+(?=[A-Za-z])/.test(line)) {
    return line.replace(/^[€G]\s+/, "6 ");
  }
  if (expectedNextRow === 8 && /^B\s+(?=[A-Za-z])/.test(line)) {
    return line.replace(/^B\s+/, "8 ");
  }
  return line;
}

function stripLeadingNoise(s: string): string {
  return s.replace(/^[\s\-–—:;.,|]+|[\s\-–—:;.,|]+$/g, "").replace(/\s{2,}/g, " ").trim();
}

function extractMoneyAfterLabel(text: string, labelPattern: RegExp): number {
  const match = text.match(labelPattern);
  if (!match || !match[1]) return 0;
  return parseNumericToken(match[1]);
}

function detectDate(text: string): string {
  const today = new Date().toISOString().split("T")[0];

  const labeledMatch =
    text.match(/(?:Bill\s*Date|Invoice\s*Date|Quote\s*Date|Quotation\s*Date|Estimate\s*Date|Date)\s*[:.]?\s*(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/i) ||
    text.match(/(?:Bill\s*Date|Invoice\s*Date|Date)\s*[:.]?\s*(\d{4})[./-](\d{1,2})[./-](\d{1,2})/i);

  if (labeledMatch) {
    if (labeledMatch[1].length === 4) {
      const y = labeledMatch[1];
      const m = labeledMatch[2].padStart(2, "0");
      const d = labeledMatch[3].padStart(2, "0");
      if (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31) return `${y}-${m}-${d}`;
    } else {
      const d = labeledMatch[1].padStart(2, "0");
      const m = labeledMatch[2].padStart(2, "0");
      let y = labeledMatch[3];
      if (y.length === 2) y = `20${y}`;
      if (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31) return `${y}-${m}-${d}`;
    }
  }

  const anyDate = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (anyDate) {
    const d = anyDate[1].padStart(2, "0");
    const m = anyDate[2].padStart(2, "0");
    const y = anyDate[3];
    if (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31) return `${y}-${m}-${d}`;
  }

  return today;
}

function extractCustomerDetails(lines: string[], fullText: string) {
  let name = "";
  let project = "";
  let location = "";
  let phone = "";
  let gstin: string | undefined;

  // Separate header lines (before item table or totals) to avoid picking up item descriptions/terms
  const headerLines: string[] = [];
  for (const line of lines) {
    if (
      /^(?:s\.?\s*no\.?|sr\.?\s*no\.?|#\s+item|item\s+description|total\s+in\s+words|terms\s*(?:&|and)\s*conditions)/i.test(line)
    ) {
      break;
    }
    if (/^\d{1,2}\s+[A-Za-z].*(?:\d{3,4}\s*[xX×*]\s*\d{3,4}|Rs\.?\s*\d|₹\s*\d|\d+\.\d{2}\s*$)/i.test(line)) {
      break;
    }
    headerLines.push(line);
  }
  const headerText = headerLines.join("\n");

  // 1. Explicit Customer Name label
  const nameLabelMatch = headerText.match(
    /(?:Customer\s*Name|Client\s*Name|Party\s*Name|Buyer\s*Name|Customer|Client|Name)\s*[:.]\s*([^\n\r]+)/i
  );
  if (nameLabelMatch) {
    const candidate = stripLeadingNoise(
      nameLabelMatch[1]
        .split(/\b(?:Phone|Mob|Mobile|Date|Village|Project|Building|Flat|GSTIN)\s*[:.]/i)[0]
        .replace(/^(?:Mr|Mrs|Ms|M\/s)\.?\s*/i, "")
    );
    if (candidate.length >= 2 && candidate.length <= 80 && !/^frame your vision$/i.test(candidate)) {
      name = candidate;
    }
  }

  // 2. "CUSTOMER DETAILS / BILLED TO:" or "Bill To:" block format
  // Supports Glass Care exact layout:
  //   Line 1: Customer Name (optionally "Name    Project" on 2-column OCR)
  //   Line 2: Location / Flat (optional)
  //   Line 3: Project / Building (optional)
  //   Line 4: "<State>, India"
  if (!name) {
    const billToIdx = headerLines.findIndex((l) =>
      /(?:BILLED\s*TO|BILL\s*TO|CUSTOMER\s*DETAILS|CUSTOMER\s+D[A-Z\s]{1,10}\s*[/|IJ]\s*B[A-Z\s]{1,8}\s*TO|SHIP\s*TO|PARTY\s*DETAILS)/i.test(l)
    );
    if (billToIdx !== -1) {
      const inlineMatch = headerLines[billToIdx].match(/(?:BILLED\s*TO|BILL\s*TO|SHIP\s*TO)\s*[:.]\s*([A-Za-z].+)/i);
      if (inlineMatch && inlineMatch[1].trim().length >= 2 && !/CUSTOMER/i.test(inlineMatch[1])) {
        name = stripLeadingNoise(inlineMatch[1].replace(/^(?:Mr|Mrs|Ms|M\/s)\.?\s*/i, ""));
      } else {
        const blockLines: string[] = [];
        for (let i = billToIdx + 1; i < Math.min(billToIdx + 7, headerLines.length); i++) {
          const cand = headerLines[i].trim();
          if (!cand) continue;
          if (/^(?:Phone|Mob|Date|GSTIN|Customer\s*GSTIN|S\.?\s*No|#\s+Item|Item\s+Description)/i.test(cand)) break;
          if (/^[A-Za-z\s]+,\s*India$/i.test(cand)) break;
          blockLines.push(cand);
        }
        if (blockLines.length > 0) {
          const parts = blockLines[0].split(/\s{2,}/).map((p) => p.trim()).filter(Boolean);
          name = stripLeadingNoise(parts[0].replace(/^(?:Mr|Mrs|Ms|M\/s)\.?\s*/i, ""));
          if (!project && parts[1] && !/phone|mob/i.test(parts[1])) {
            project = stripLeadingNoise(parts[1]);
          }
          if (blockLines.length >= 2 && !location) {
            const locParts = blockLines[1].split(/\s{2,}/).map((p) => p.trim()).filter(Boolean);
            location = stripLeadingNoise(locParts[0].replace(/,\s*(?:Karnataka|India).*$/i, ""));
          }
          if (blockLines.length >= 3 && !project) {
            project = stripLeadingNoise(blockLines[2]);
          }
        }
      }
    }
  }

  // 3. Project / Village / Building / Site
  const projectLabelMatch = headerText.match(
    /(?:Village|Project|Building|Site)\s*[:.]\s*([^\n\r]+)/i
  );
  if (projectLabelMatch) {
    const candidate = stripLeadingNoise(
      projectLabelMatch[1].split(/\b(?:Phone|Mob|Mobile|Date|Flat|Unit|Location|GSTIN)\s*[:.]/i)[0]
    );
    if (candidate.length >= 2 && candidate.length <= 100) {
      project = candidate;
    }
  }

  // 4. Flat / Unit / Location / Shop / Address
  const flatLabelMatch = headerText.match(
    /(?:Flat(?:\s*No\.?)?|Unit(?:\s*No\.?)?|Location|Shop|Address)\s*[:.]\s*([^\n\r]+)/i
  );
  if (flatLabelMatch) {
    const candidate = stripLeadingNoise(
      flatLabelMatch[1].split(/\b(?:Phone|Mob|Mobile|Date|Project|Village|GSTIN)\s*[:.]/i)[0]
    );
    if (candidate.length >= 1 && candidate.length <= 100) {
      location = candidate;
    }
  } else {
    // Check standalone flat pattern like "A 303" or "B-204" in header region after customer block
    const unitMatch = headerText.match(/(?:^|\n|\s)([A-Z]\s*[-/]?\s*\d{2,4})(?=\s*,|\s+Karnataka|\s+India|\s+Phone|\s*$)/m);
    if (unitMatch) {
      location = unitMatch[1].replace(/\s+/g, " ").trim();
    }
  }

  // Check if title has work/location subtitle e.g. "QUOTATION - MEDICAL STORE"
  if (!location) {
    const titleSubMatch = headerText.match(/(?:QUOTATION|ESTIMATE|BILL|INVOICE)[ \t]*[-–][ \t]*([A-Za-z][A-Za-z0-9 \t]{2,40})(?=\r?\n|$)/i);
    if (titleSubMatch) {
      const sub = stripLeadingNoise(titleSubMatch[1]);
      if (!/^(?:GCE|NO|DATE|TOTAL|TAX)/i.test(sub)) {
        location = sub
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase());
      }
    }
  }

  // 5. Phone (ignoring GCE's own business phone)
  const phoneRegex = /(?:Phone|Mob(?:ile)?|Ph|Tel|Contact)?\s*[:.]?\s*(?:\+?91[-\s]?)?([6-9]\d{9})\b/gi;
  for (const m of fullText.matchAll(phoneRegex)) {
    const digits = m[1];
    if (!GCE_OWN_PHONES.has(digits)) {
      phone = digits;
      break;
    }
  }

  // 6. GSTIN (ignoring GCE's own GSTIN)
  const gstinRegex = /\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/g;
  for (const m of fullText.matchAll(gstinRegex)) {
    if (m[1] !== GCE_OWN_GSTIN) {
      gstin = m[1];
      break;
    }
  }

  return { name, project, location, phone, gstin };
}

function parseLineItemRow(rawLine: string, expectedNextRow: number): ExtractedLineItem | null {
  if (!rawLine || rawLine.length < 5) return null;
  if (isHeaderOrFooterLine(rawLine)) return null;

  const normalized = normalizeRowPrefix(rawLine, expectedNextRow);

  // Must start with a serial number (1-99) followed by space/dot/paren and text
  const rowMatch = normalized.match(/^(\d{1,2})[.)]?\s+([A-Za-z][^\n]*)$/);
  if (!rowMatch) return null;

  const rowNum = parseInt(rowMatch[1], 10);
  if (rowNum <= 0 || rowNum > 99) return null;

  const rest = rowMatch[2].trim();

  // Reject lines that are obviously terms & conditions sentences or addresses
  if (
    /^(?:Order\s+once|Any\s+complaint|All\s+disputes|Initial\s+payment|Interim\s+payment|No\.?\s*\d|GSTIN|Goods\s+once|Subject\s+to|Payment\s+terms)/i.test(rest)
  ) {
    return null;
  }

  // Extract dimensions (e.g. "760 x 2290", "2133 x 600 mm", "27x27")
  let height = 0;
  let width = 0;
  let thickness: number | undefined;
  let measureValue = 0;

  const mmDimMatch = rest.match(/(\d{3,4})\s*[xX×*]\s*(\d{3,4})(?:\s*(?:mm|MM))?/);
  if (mmDimMatch) {
    const d1 = parseInt(mmDimMatch[1], 10);
    const d2 = parseInt(mmDimMatch[2], 10);
    // Keep larger as height only when first looks like width? Preserve natural order or H x W
    height = d1;
    width = d2;
  } else {
    // Check single large mm measurement (e.g., "2420")
    const singleMmMatch = rest.match(/\b(\d{3,4})\b/);
    if (singleMmMatch) {
      const v = parseInt(singleMmMatch[1], 10);
      if (v >= 150 && v <= 5000 && !/^\d{4}$/.test(rest.trim())) {
        // Only treat as dimension if followed by mm or Square/Cubic/Sft/Cft
        if (new RegExp(`${v}\\s*(?:mm|square|cubic|sft|cft)`, "i").test(rest)) {
          height = v;
        }
      }
    }
  }

  const deepMatch = rest.match(/(?:Deep|Depth|Thk|Thick(?:ness)?)\s*[:.]?\s*(\d{1,4})/i);
  if (deepMatch) {
    thickness = parseInt(deepMatch[1], 10);
  }

  const measureMatch = rest.match(/(?:Cubic|Square|Area|Vol)?\s*(\d+(?:\.\d+)?)\s*(?:Cft|Sft|Sq\.?\s*ft|Cu\.?\s*ft)/i);
  if (measureMatch) {
    measureValue = parseFloat(measureMatch[1]) || 0;
  }

  // Extract trailing financial columns cleanly (strip inline dimensions and currency labels first)
  let tailSource = rest;
  // Remove explicit dimension pattern from numeric extraction so 2133 x 600 aren't mistaken for rate/amount
  tailSource = tailSource.replace(/\b\d{1,4}\s*[xX×*]\s*\d{1,4}(?:\s*(?:mm|in|ft|cm))?\b/gi, " ");
  tailSource = tailSource.replace(/\b(?:Deep|Depth)\s*\d{1,4}\b/gi, " ");
  tailSource = tailSource.replace(/\b\d+\s*(?:Nos?|No|Pcs?|Sets?)\b/gi, " ");
  tailSource = tailSource.replace(/\b(?:Cubic|Square)\s*\d+(?:\.\d+)?\s*(?:Cft|Sft|Sqft)?\b/gi, " ");
  tailSource = tailSource.replace(/\b(?:Rs\.?|INR|₹|Re\.?)\s*/gi, " ");

  // Match numbers at end of line (ignore negative signs unless actual minus)
  // Normalize OCR dot-as-thousands glitches like "52.500,00" or "52.500.00" -> "52500.00"
  const normalizedTail = tailSource
    .replace(/\b(\d{1,2})\.(\d{3})[,.](\d{2})\b/g, "$1$2.$3")
    .replace(/\b(\d{1,2}),(\d{2}),(\d{3})(?:[.,](\d{2}))?\b/g, (_, a, b, c, d) => (d ? `${a}${b}${c}.${d}` : `${a}${b}${c}`));
  const numericMatches = normalizedTail.match(/\b\d{1,3}(?:,\d{2,3})*(?:\.\d+)?\b|\b\d+(?:\.\d+)?\b/g) || [];
  const nums = numericMatches.map((n) => parseFloat(n.replace(/,/g, ""))).filter((n) => Number.isFinite(n) && n >= 0);

  let quantity = 1;
  let rate = 0;
  let amount = 0;

  // Detect GCE Tax Invoice rows that contain inline GST % columns:
  // e.g. "... <HSN> <Qty> <Rate> <CGST%> <CGSTAmt> <SGST%> <SGSTAmt> <Amount>"
  // or   "... <HSN> <Qty> <Rate> <IGST%> <IGSTAmt> <Amount>"
  const hasCgstSgstCols =
    /\d+(?:\.\d+)?%.*\d+(?:\.\d+)?%/.test(rest) && nums.length >= 7;
  const hasIgstCol =
    !hasCgstSgstCols && /\d+(?:\.\d+)?%/.test(rest) && nums.length >= 5;

  if (hasCgstSgstCols) {
    // [... qty, rate, cgst%, cgstAmt, sgst%, sgstAmt, amount]
    amount = nums[nums.length - 1];
    rate = nums[nums.length - 6];
    const q = nums[nums.length - 7];
    if (q > 0 && q <= 5000) quantity = q;
  } else if (hasIgstCol) {
    // [... qty, rate, igst%, igstAmt, amount]
    amount = nums[nums.length - 1];
    rate = nums[nums.length - 4];
    const q = nums[nums.length - 5];
    if (q > 0 && q <= 5000) quantity = q;
  } else if (nums.length >= 2) {
    amount = nums[nums.length - 1];
    rate = nums[nums.length - 2];

    if (nums.length >= 3) {
      const candidateQty = nums[nums.length - 3];
      // Check if candidateQty looks like a real quantity (<= 200 and not the single mm dimension)
      const isDimensionLike = candidateQty >= 500 && height === candidateQty && width === 0;
      if (!isDimensionLike && candidateQty > 0 && candidateQty <= 500) {
        quantity = candidateQty;
      }
    }

    // Sanity check: if measureValue was omitted from regex stripping and equals nums[n-3], keep qty = 1
    if (measureValue > 0 && Math.abs(quantity - measureValue) < 0.05) {
      quantity = 1;
    }

    // If amount < rate (possible OCR swap or trailing unit), verify carefully
    if (amount === 0 && rate > 0) {
      amount = Math.round(rate * quantity * 100) / 100;
    }
  } else if (nums.length === 1) {
    amount = nums[0];
    rate = amount;
  } else {
    // A line starting with a digit and having ZERO numbers anywhere else is almost never a quotation line item
    return null;
  }

  // Require a sensible positive monetary amount for real rows
  if (amount <= 0 && rate <= 0) return null;

  // Reject lines that are obviously random OCR noise with tiny fake amount (e.g. "E bp ECAT OBST S6AT tcsT 3")
  if (amount < 20 && height === 0 && width === 0 && nums.length === 1) {
    return null;
  }

  // Clean description text
  let description = rest
    // Remove trailing amount/rate/qty columns
    .replace(/(?:\s+(?:Rs\.?|₹|INR)?\s*\d{1,3}(?:,\d{2,3})*(?:\.\d+)?){1,3}\s*$/i, "")
    .replace(/\s+(?:Rs\.?|₹|INR)\s*$/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  // Also grab a clean short item name without dimensions
  let itemName = description
    .replace(/\b\d{1,4}\s*[xX×*]\s*\d{1,4}(?:\s*(?:mm|in|ft|cm))?\b/gi, "")
    .replace(/\b(?:Deep|Depth)\s*\d{1,4}\b/gi, "")
    .replace(/\b(?:Cubic|Square)\s*\d+(?:\.\d+)?\s*(?:Cft|Sft|Sqft)?\b/gi, "")
    .replace(/[-–—,:;|]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (!description || description.length < 2) description = `Item #${rowNum}`;
  if (!itemName || itemName.length < 2) itemName = description;

  return {
    id: `ocr-item-${rowNum}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    category: detectCategory(itemName),
    itemName,
    description,
    height,
    width,
    ...(thickness ? { thickness } : {}),
    quantity: quantity > 0 ? quantity : 1,
    rate,
    amount,
    ...(measureValue > 0 ? { sqft: measureValue } : {}),
  };
}

export function parseOcrText(text: string): ExtractedQuotationDoc {
  const normalizedText = (text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalizedText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Document Type
  let docType: "Bill" | "Invoice" | "Estimate" | "Quotation" = "Quotation";
  if (/\bTAX\s*INVOICE\b|\bINVOICE\b/i.test(normalizedText)) docType = "Invoice";
  else if (/\bQUOTATION\b/i.test(normalizedText)) docType = "Quotation";
  else if (/\bESTIMATE\b/i.test(normalizedText)) docType = "Estimate";
  else if (/\bBILL\b/i.test(normalizedText)) docType = "Bill";

  // 2. Document Number
  let quoteNumber = "";
  const explicitNumMatch =
    normalizedText.match(/\b(GCE-(?:Bill|Invoice|Inv|Est|QUOT|Quot|DOC)-[A-Za-z0-9-]+)\b/i) ||
    normalizedText.match(/(?:Bill\s*No\.?|Invoice\s*No\.?|Quote\s*No\.?|Quotation\s*No\.?|Estimate\s*No\.?|Doc\s*No\.?|#\s*[:.])\s*([A-Za-z0-9][A-Za-z0-9/-]{2,})/i);

  if (explicitNumMatch && explicitNumMatch[1]) {
    quoteNumber = explicitNumMatch[1].trim();
  } else {
    quoteNumber = `GCE-IMP-${Date.now().toString().slice(-4)}`;
  }

  // 3. Date
  const dateStr = detectDate(normalizedText);

  // 4. Customer Details
  const customer = extractCustomerDetails(lines, normalizedText);

  // 5. State Detection
  let state = "Karnataka";
  if (customer.gstin && STATE_CODE_MAP[customer.gstin.slice(0, 2)]) {
    state = STATE_CODE_MAP[customer.gstin.slice(0, 2)];
  } else {
    for (const st of KNOWN_STATES) {
      if (new RegExp(`\\b${st}\\b`, "i").test(normalizedText)) {
        state = st;
        break;
      }
    }
  }

  // 6. Payment Mode
  let paymentMode: "Paid" | "Pending" | "In Progress" = "Pending";
  if (/Payment\s*(?:Status|Mode)\s*[:.]?\s*Paid\b|\bFully\s*Paid\b/i.test(normalizedText)) {
    paymentMode = "Paid";
  } else if (/In\s*Progress|Partial/i.test(normalizedText)) {
    paymentMode = "In Progress";
  }

  // 7. Financial Totals
  const subtotal = extractMoneyAfterLabel(
    normalizedText,
    /(?:Sub\s*Total|Subtotal|Taxable\s*(?:Value|Amount))\s*[:.]?\s*(?:Rs\.?|₹|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i
  );
  const cgst = extractMoneyAfterLabel(
    normalizedText,
    /\bCGST\s*(?:\([^)]*\))?\s*[:.]?\s*(?:Rs\.?|₹|INR)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{2})/i
  );
  const sgst = extractMoneyAfterLabel(
    normalizedText,
    /\bSGST\s*(?:\([^)]*\))?\s*[:.]?\s*(?:Rs\.?|₹|INR)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{2})/i
  );
  const igst = extractMoneyAfterLabel(
    normalizedText,
    /\bIGST\s*(?:\([^)]*\))?\s*[:.]?\s*(?:Rs\.?|₹|INR)?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+\.\d{2})/i
  );

  // Match Grand Total / TOTAL carefully without matching "Sub Total" or "Total in Words"
  let grandTotal = 0;
  const grandTotalPatterns = [
    /\bGrand\s*Total\s*[:.]?\s*(?:Rs\.?|₹|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /\bBalance\s*Due\s*[:.]?\s*(?:Rs\.?|₹|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /\bTOTAL\s*:\s*(?:Rs\.?|₹|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /\bTotal\s*Amount\s*[:.]?\s*(?:Rs\.?|₹|INR)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?<!Sub\s)(?<!Sub)(?:^|\n)\s*Total\s+(?:Rs\.?|₹|INR)?\s*([\d,]+(?:\.\d{1,2})?)/im,
    /(?<!Sub\s)\bTotal\s+(?:Rs\.?|₹|INR)?\s*(\d{1,2},\d{2},\d{3}(?:\.\d{1,2})?|\d{1,3},\d{3}(?:\.\d{1,2})?)/i,
  ];
  for (const pat of grandTotalPatterns) {
    const val = extractMoneyAfterLabel(normalizedText, pat);
    if (val > 0) {
      grandTotal = val;
      break;
    }
  }

  // 8. Parse real line items (stop at totals/terms/footer sections)
  const items: ExtractedLineItem[] = [];
  let inFooter = false;
  let expectedNextRow = 1;

  for (const line of lines) {
    if (
      /^(?:TOTAL\s+IN\s+WORDS|TERMS\s*(?:&|and)\s*CONDITIONS|Thanks\s+for\s+your\s+business|Sub\s*Total\b|Grand\s*Total\b)/i.test(line)
    ) {
      inFooter = true;
      continue;
    }
    if (inFooter) continue;

    const item = parseLineItemRow(line, expectedNextRow);
    if (item) {
      items.push(item);
      expectedNextRow = items.length + 1;
    }
  }

  // 9. Reconcile totals only when missing (never fabricate line items!)
  const itemsSum = Math.round(items.reduce((acc, it) => acc + (it.amount || 0), 0) * 100) / 100;
  const finalSubtotal = subtotal > 0 ? subtotal : itemsSum;
  const finalGrandTotal = grandTotal > 0 ? grandTotal : Math.round((finalSubtotal + cgst + sgst + igst) * 100) / 100;

  return {
    docType,
    quoteNumber,
    date: dateStr,
    state,
    paymentMode,
    paidAmount: paymentMode === "Paid" ? finalGrandTotal : 0,
    customer: {
      name: customer.name,
      project: customer.project,
      location: customer.location,
      phone: customer.phone,
      ...(customer.gstin ? { gstin: customer.gstin } : {}),
    },
    items,
    totals: {
      subtotal: finalSubtotal,
      cgst,
      sgst,
      igst,
      payable: finalGrandTotal,
    },
    rawOcrText: normalizedText,
  };
}
