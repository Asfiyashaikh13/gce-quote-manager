import { describe, it, expect } from "vitest";
import { parseOcrText } from "../parseText";

describe("parseOcrText", () => {
  it("parses a completely new customer quotation without leaking any sample data", () => {
    const raw = `
      Glass Care Enterprises
      QUOTATION
      Quote No: GCE-QUOT-991
      Date: 15/12/2026
      Customer Name: Mr. Rajesh Kumar
      Project: Prestige Lakeview
      Flat: B-402
      Phone: 9876543210
      S.No Description Size Qty Rate Amount
      1 Toughened Glass 12mm 1800 x 900 mm 2 450 15,750.00
      2 Mirror Beveled 1200 x 600 mm 1 320 2,560.00
      Sub Total 18,310.00
      CGST (9%) 1,647.90
      SGST (9%) 1,647.90
      Grand Total 21,605.80
    `;

    const doc = parseOcrText(raw);
    expect(doc.docType).toBe("Quotation");
    expect(doc.quoteNumber).toBe("GCE-QUOT-991");
    expect(doc.date).toBe("2026-12-15");
    expect(doc.customer.name).toBe("Rajesh Kumar");
    expect(doc.customer.project).toBe("Prestige Lakeview");
    expect(doc.customer.location).toBe("B-402");
    expect(doc.customer.phone).toBe("9876543210");
    expect(doc.items).toHaveLength(2);
    expect(doc.items[0].height).toBe(1800);
    expect(doc.items[0].width).toBe(900);
    expect(doc.items[0].quantity).toBe(2);
    expect(doc.items[0].rate).toBe(450);
    expect(doc.items[0].amount).toBe(15750);
    expect(doc.items[1].category).toBe("Mirror");
    expect(doc.totals.subtotal).toBe(18310);
    expect(doc.totals.cgst).toBe(1647.9);
    expect(doc.totals.sgst).toBe(1647.9);
    expect(doc.totals.payable).toBe(21605.8);
  });

  it("parses Medical Store style quotation generically from text", () => {
    const raw = `
      QUOTATION - MEDICAL STORE
      Customer Name: Sayed Kalleem
      Village: Haskote Kabbakenhalli
      Date: 28/10/2026
      Work: Metal Powder Coated with Glass & Sheet Installation Racks
      S.No. Description Specification Qty/Measure Rate Amount
      1 First Rack 760 x 2290 Deep 460 Cubic 29.0625 Cft Rs 1050 Rs 30,516
      2 Second Rack 540 x 1240 Deep 355 Cubic 13.50 Cft Rs 1050 Rs 14,175
      5 Front Glass 1230 x 1000 Square 13.24 Sft Rs 1050 Rs 13,902
      6 Centre Hanging Rack 4x4 Square 16.00 Sft Rs 750 Rs 12,000
      TOTAL : Rs 1,17,907
    `;

    const doc = parseOcrText(raw);
    expect(doc.docType).toBe("Quotation");
    expect(doc.customer.name).toBe("Sayed Kalleem");
    expect(doc.customer.project).toBe("Haskote Kabbakenhalli");
    expect(doc.customer.location).toBe("Medical Store");
    expect(doc.date).toBe("2026-10-28");
    expect(doc.items).toHaveLength(4);
    expect(doc.items[0].height).toBe(760);
    expect(doc.items[0].width).toBe(2290);
    expect(doc.items[0].thickness).toBe(460);
    expect(doc.items[0].rate).toBe(1050);
    expect(doc.items[0].amount).toBe(30516);
    expect(doc.items[2].itemName).toContain("Front Glass");
    expect(doc.totals.payable).toBe(117907);
  });

  it("ignores GCE's own GSTIN and phone while extracting customer details from a GCE bill", () => {
    const raw = `
      GC Glass Care Enterprises BILL
      #: GCE-Bill-045
      Bill Date : 04/12/2026
      GSTIN 29BNYPN6916L1ZU | 91-9045988552 | glasscare.enter55@gmail.com
      CUSTOMER DETAILS / BILLED TO:
      Anita Desai   Sobha Dream Acres
      C 704, Karnataka, India Phone: 9900112233
      GSTIN: 27ABCDE1234F1Z5
      # ITEM DESCRIPTION SIZE / DIMENSIONS QTY RATE AMOUNT
      1 Pooja Door Glass 2100 x 900 mm 1 420.00 8,820.00
      2 Aluminium Shutters 1500 x 600 mm 2 565.00 11,300.00
      Sub Total 20,120.00
      CGST (9%) 1,810.80
      SGST (9%) 1,810.80
      Total 23,741.60
      Payment Status Paid
    `;

    const doc = parseOcrText(raw);
    expect(doc.docType).toBe("Bill");
    expect(doc.quoteNumber).toBe("GCE-Bill-045");
    expect(doc.customer.name).toBe("Anita Desai");
    expect(doc.customer.project).toBe("Sobha Dream Acres");
    expect(doc.customer.phone).toBe("9900112233");
    expect(doc.customer.gstin).toBe("27ABCDE1234F1Z5");
    expect(doc.state).toBe("Maharashtra"); // from GSTIN prefix 27
    expect(doc.paymentMode).toBe("Paid");
    // Must NOT hijack into Renuka Ma'am even though "Pooja" appears!
    expect(doc.customer.name).not.toContain("Renuka");
    expect(doc.items).toHaveLength(2);
    expect(doc.totals.payable).toBe(23741.6);
  });

  it("does not fabricate fake items or fake customer when text has no line items", () => {
    const raw = `
      Create New Quotation
      Fast quote generator — auto-calculates areas, GST & totals
      Customer Name *
      Building / Project
      Cancel Save & Create Quotation
    `;

    const doc = parseOcrText(raw);
    expect(doc.customer.name).toBe("");
    expect(doc.items).toHaveLength(0);
    expect(doc.totals.payable).toBe(0);
  });

  it("normalizes sequential OCR prefix glitches (S$ -> 5, € -> 6) inside item tables", () => {
    const raw = `
      QUOTATION
      Customer Name: Farhan Ahmed
      1 Item One 1000 x 500 mm 1 100 500
      2 Item Two 1000 x 500 mm 1 100 500
      3 Item Three 1000 x 500 mm 1 100 500
      4 Item Four 1000 x 500 mm 1 100 500
      S$ Front Glass 1230 x 1000 mm 1 1050 13,902
      € Centre Rack 1200 x 1200 mm 1 750 12,000
    `;

    const doc = parseOcrText(raw);
    expect(doc.items).toHaveLength(6);
    expect(doc.items[4].itemName).toContain("Front Glass");
    expect(doc.items[5].itemName).toContain("Centre Rack");
  });

  it("parses exact Glass Care Bill multi-line customer block", () => {
    const raw = `
      GC   Glass Care Enterprises   BILL
      #: GCE-Bill-088
      Bill Date : 18/12/2026
      GSTIN 29BNYPN6916L1ZU | 91-9045988552
      Customer Details / Billed To:
      Mohammed Imran
      Flat 402
      Skyline Heights
      Karnataka, India
      Phone: 9880011223
      #   Item Description   Size / Dimensions   Qty   Rate   Amount
      1   Toughened Glass 10mm   1800 x 900 mm   2   420.00   14,700.00
      Sub Total   14,700.00
      CGST (9%)   1,323.00
      SGST (9%)   1,323.00
      Total   17,346.00
    `;
    const doc = parseOcrText(raw);
    expect(doc.docType).toBe("Bill");
    expect(doc.quoteNumber).toBe("GCE-Bill-088");
    expect(doc.customer.name).toBe("Mohammed Imran");
    expect(doc.customer.location).toBe("Flat 402");
    expect(doc.customer.project).toBe("Skyline Heights");
    expect(doc.customer.phone).toBe("9880011223");
    expect(doc.items).toHaveLength(1);
    expect(doc.items[0].height).toBe(1800);
    expect(doc.items[0].width).toBe(900);
    expect(doc.items[0].quantity).toBe(2);
    expect(doc.items[0].rate).toBe(420);
    expect(doc.items[0].amount).toBe(14700);
    expect(doc.totals.payable).toBe(17346);
  });

  it("parses exact Glass Care Tax Invoice rows with HSN and inline CGST/SGST columns", () => {
    const raw = `
      Glass Care Enterprises   TAX INVOICE
      #: GCE-INV-102
      Invoice Date : 18/12/2026
      Bill To:
      Priya Nair
      Villa 12
      Palm Meadows
      Karnataka, India
      Phone: 9845123456
      # Description HSN/SAC Qty Rate CGST % CGST Amt SGST % SGST Amt Amount
      1 Clear Mirror 5mm 7009 2 350.00 9% 63.00 9% 63.00 826.00
      2 Toughened Partition 12mm 7007 1 1200.00 9% 108.00 9% 108.00 1,416.00
      Sub Total 1,900.00
      CGST (9%) 171.00
      SGST (9%) 171.00
      Total 2,242.00
    `;
    const doc = parseOcrText(raw);
    expect(doc.docType).toBe("Invoice");
    expect(doc.customer.name).toBe("Priya Nair");
    expect(doc.items).toHaveLength(2);
    expect(doc.items[0].quantity).toBe(2);
    expect(doc.items[0].rate).toBe(350);
    expect(doc.items[0].amount).toBe(826);
    expect(doc.items[1].quantity).toBe(1);
    expect(doc.items[1].rate).toBe(1200);
    expect(doc.items[1].amount).toBe(1416);
    expect(doc.totals.payable).toBe(2242);
  });
});
