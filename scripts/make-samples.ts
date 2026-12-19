/**
 * Generates the fictional sample trade documents of the LC-2026-001 deal (spec pages 5–6) into samples/.
 * Run: npx tsx scripts/make-samples.ts   (or: npm run samples)
 *
 * All values equal the reference data set shared with the ENGINE fixtures (src/lib/fixtures/lc2026001.ts).
 * Layout rule for the text-layer fallback (src/lib/ai/heuristics.ts): every "label: value" pair sits on one
 * baseline; table cells of one row share a baseline; booleans are printed as words (SIGNED / PRESENT).
 * StandardFonts only → ASCII text only.
 */
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve(process.cwd(), "samples");
const INK = rgb(0.04, 0.043, 0.063);
const GRAY = rgb(0.36, 0.38, 0.45);
const LINE = rgb(0.6, 0.62, 0.68);
const BLUE = rgb(0.18, 0.36, 1);
const A4: [number, number] = [595.28, 841.89];

interface Fonts { reg: PDFFont; bold: PDFFont; mono: PDFFont; monoBold: PDFFont; ital: PDFFont }

async function newDoc(title: string): Promise<{ doc: PDFDocument; f: Fonts }> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor("Aniq sample generator (fictional data)");
  doc.setProducer("Aniq");
  doc.setCreationDate(new Date("2026-11-18T09:00:00Z"));
  doc.setModificationDate(new Date("2026-11-18T09:00:00Z"));
  const f: Fonts = {
    reg: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier),
    monoBold: await doc.embedFont(StandardFonts.CourierBold),
    ital: await doc.embedFont(StandardFonts.HelveticaOblique),
  };
  return { doc, f };
}

function text(p: PDFPage, s: string, x: number, y: number, font: PDFFont, size = 9, color = INK) {
  p.drawText(s, { x, y, font, size, color });
}
function rect(p: PDFPage, x: number, y: number, w: number, h: number, width = 0.8, color = LINE) {
  p.drawRectangle({ x, y, width: w, height: h, borderColor: color, borderWidth: width });
}
function hline(p: PDFPage, x1: number, x2: number, y: number, width = 0.6, color = LINE) {
  p.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: width, color });
}
function wrap(s: string, max: number): string[] {
  const words = s.split(" ");
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max) { out.push(cur.trim()); cur = w; } else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  return out;
}
function footer(p: PDFPage, f: Fonts, left: string, pageNo: number, pages: number) {
  hline(p, 40, 555, 40, 0.4);
  text(p, left, 40, 28, f.reg, 7, GRAY);
  text(p, `Page ${pageNo} of ${pages}`, 505, 28, f.reg, 7, GRAY);
  text(p, "FICTIONAL SAMPLE DOCUMENT - FOR DEMONSTRATION ONLY", 210, 28, f.reg, 6.5, GRAY);
}
/** label + value on the same baseline. */
function kv(p: PDFPage, f: Fonts, label: string, value: string, x: number, y: number, valueX: number, size = 9) {
  text(p, label, x, y, f.reg, size - 0.5, GRAY);
  text(p, value, valueX, y, f.bold, size);
}
function stampCircle(p: PDFPage, f: Fonts, cx: number, cy: number, lines: string[]) {
  p.drawCircle({ x: cx, y: cy, size: 34, borderColor: BLUE, borderWidth: 1.4, opacity: 0, borderOpacity: 0.85 });
  p.drawCircle({ x: cx, y: cy, size: 28, borderColor: BLUE, borderWidth: 0.6, opacity: 0, borderOpacity: 0.85 });
  lines.forEach((l, i) => text(p, l, cx - l.length * 1.75, cy + 6 - i * 8, f.bold, 6, BLUE));
}
function signatureScribble(p: PDFPage, x: number, y: number) {
  p.drawSvgPath("M0 0 C 10 -14, 18 10, 26 -2 S 40 -12, 48 2 S 62 8, 70 -4", { x, y, borderColor: INK, borderWidth: 1 });
}

/* ─────────────────────────── LC (MT700) ─────────────────────────── */

const LC_FIELDS_P1: Array<[string, string, string[]]> = [
  ["27", "Sequence of Total", ["1/1"]],
  ["40A", "Form of Documentary Credit", ["IRREVOCABLE"]],
  ["20", "Documentary Credit Number", ["LC-2026-001"]],
  ["31C", "Date of Issue", ["261102"]],
  ["40E", "Applicable Rules", ["UCP LATEST VERSION"]],
  ["31D", "Date and Place of Expiry", ["261204 TASHKENT"]],
  ["52D", "Issuing Bank", ["Berliner Handelsbank AG, Berlin"]],
  ["50", "Applicant", ["Berlin Fashion GmbH", "Friedrichstrasse 100", "10117 Berlin, Germany"]],
  ["59", "Beneficiary", ["Azam Textile LLC", "12 Bunyodkor Avenue, Chilanzar", "Tashkent, Uzbekistan"]],
  ["32B", "Currency Code, Amount", ["USD500000,00"]],
  ["41D", "Available With ... By ...", ["KDB Bank Uzbekistan, Tashkent", "BY PAYMENT"]],
  ["42C", "Drafts at ...", ["SIGHT"]],
  ["43P", "Partial Shipments", ["PROHIBITED"]],
  ["43T", "Transhipment", ["PROHIBITED"]],
  ["44A", "Place of Taking in Charge/Dispatch from .../Place of Receipt", ["TASHKENT, UZBEKISTAN"]],
  ["44B", "Place of Final Destination/For Transportation to .../Place of Delivery", ["BERLIN, GERMANY"]],
  ["44C", "Latest Date of Shipment", ["261120"]],
  ["45A", "Description of Goods and/or Services", [
    "100% COTTON T-SHIRTS",
    "QUANTITY: EXACTLY 100000 PCS",
    "UNIT PRICE: USD 5.00 PER PC",
    "DELIVERY TERMS: DAP BERLIN (INCOTERMS 2020)",
  ]],
];
const LC_FIELDS_P2: Array<[string, string, string[]]> = [
  ["46A", "Documents Required", [
    "1) SIGNED COMMERCIAL INVOICE IN 3 ORIGINALS INDICATING LC NUMBER LC-2026-001.",
    "2) PACKING LIST IN 2 ORIGINALS.",
    "3) ORIGINAL CMR (COPY FOR SENDER) SIGNED AND STAMPED BY THE CARRIER, CONSIGNED TO BERLIN FASHION GMBH.",
    "4) CERTIFICATE OF ORIGIN ISSUED BY THE CHAMBER OF COMMERCE AND INDUSTRY OF UZBEKISTAN INDICATING INVOICE NUMBER INV-045.",
  ]],
  ["47A", "Additional Conditions", [
    "1) DOCUMENTS ISSUED EARLIER THAN THE DATE OF ISSUE OF THIS CREDIT ARE NOT ACCEPTABLE.",
    "2) A DISCREPANCY FEE OF USD 100.00 WILL BE DEDUCTED FROM THE PROCEEDS FOR EACH PRESENTATION OF DISCREPANT DOCUMENTS.",
  ]],
  ["71D", "Charges", ["ALL BANKING CHARGES OUTSIDE GERMANY ARE FOR ACCOUNT OF BENEFICIARY."]],
  ["48", "Period for Presentation in Days", ["10/DOCUMENTS TO BE PRESENTED WITHIN 10 DAYS AFTER THE DATE OF SHIPMENT BUT WITHIN THE VALIDITY OF THE CREDIT"]],
  ["49", "Confirmation Instructions", ["WITHOUT"]],
  ["78", "Instructions to the Paying/Accepting/Negotiating Bank", [
    "UPON RECEIPT OF COMPLIANT DOCUMENTS AT OUR COUNTERS WE SHALL REMIT THE PROCEEDS AS PER YOUR INSTRUCTIONS.",
  ]],
];

async function makeLc(): Promise<Uint8Array> {
  const { doc, f } = await newDoc("LC-2026-001 MT700");
  const pages = [doc.addPage(A4), doc.addPage(A4)];
  for (const [i, p] of pages.entries()) {
    // header band
    p.drawRectangle({ x: 40, y: 760, width: 515, height: 50, color: rgb(0.91, 0.94, 1) });
    text(p, "SWIFT MESSAGE  -  MT700  ISSUE OF A DOCUMENTARY CREDIT", 50, 790, f.monoBold, 11);
    text(p, "Sender: Berliner Handelsbank AG, Berlin", 50, 776, f.mono, 8.5);
    text(p, `Copy ${i + 1}/2`, 500, 790, f.mono, 8, GRAY);
    text(p, "Receiver: KDB Bank Uzbekistan, Tashkent", 50, 766, f.mono, 8.5);
    footer(p, f, "LC-2026-001 / MT700 / advised 2026-11-02", i + 1, 2);
  }
  const p1 = pages[0];
  text(p1, "Advising Bank: KDB Bank Uzbekistan, Tashkent", 50, 742, f.mono, 8.5);
  text(p1, "Message Type: 700    Priority: NORMAL    MUR: LC2026001ADV", 50, 731, f.mono, 8.5, GRAY);
  hline(p1, 40, 555, 724);
  let y = 708;
  const draw = (p: PDFPage, fields: Array<[string, string, string[]]>) => {
    for (const [tag, name, values] of fields) {
      text(p, `:${tag}:`, 50, y, f.monoBold, 9);
      text(p, name, 92, y, f.monoBold, 9);
      y -= 11;
      for (const v of values) {
        for (const l of wrap(v, 78)) { text(p, l, 92, y, f.mono, 9); y -= 11; }
      }
      y -= 5;
    }
  };
  draw(p1, LC_FIELDS_P1);
  const p2 = pages[1];
  text(p2, "Continuation of MT700 LC-2026-001", 50, 742, f.mono, 8.5, GRAY);
  hline(p2, 40, 555, 734);
  y = 716;
  draw(p2, LC_FIELDS_P2);
  hline(p2, 40, 555, y - 4);
  text(p2, "-}{5:{MAC:0A1B2C3D}{CHK:4E5F6A7B8C9D}}", 50, y - 18, f.mono, 8, GRAY);
  text(p2, "END OF MESSAGE", 50, y - 30, f.monoBold, 8.5);
  return doc.save();
}

async function makeAmendment(): Promise<Uint8Array> {
  const { doc, f } = await newDoc("LC-2026-001 Amendment 1 MT707");
  const p = doc.addPage(A4);
  p.drawRectangle({ x: 40, y: 760, width: 515, height: 50, color: rgb(1, 0.95, 0.88) });
  text(p, "SWIFT MESSAGE  -  MT707  AMENDMENT TO A DOCUMENTARY CREDIT", 50, 790, f.monoBold, 11);
  text(p, "Sender: Berliner Handelsbank AG, Berlin", 50, 776, f.mono, 8.5);
  text(p, "Receiver: KDB Bank Uzbekistan, Tashkent", 50, 766, f.mono, 8.5);
  hline(p, 40, 555, 750);
  const fields: Array<[string, string, string[]]> = [
    ["27", "Sequence of Total", ["1/1"]],
    ["20", "Sender's Reference", ["LC-2026-001"]],
    ["21", "Receiver's Reference", ["KDB-ADV-2026-1187"]],
    ["23", "Issuing Bank's Reference", ["LC-2026-001"]],
    ["52D", "Issuing Bank", ["Berliner Handelsbank AG, Berlin"]],
    ["31C", "Date of Issue", ["261102"]],
    ["26E", "Number of Amendment", ["1"]],
    ["30", "Date of Amendment", ["261115"]],
    ["22A", "Purpose of Message", ["ISSU"]],
    ["59", "Beneficiary (before this amendment)", ["Azam Textile LLC", "12 Bunyodkor Avenue, Chilanzar", "Tashkent, Uzbekistan"]],
    ["44C", "Latest Date of Shipment", ["261125"]],
    ["79Z", "Narrative", [
      "THE LATEST DATE OF SHIPMENT IS EXTENDED TO 25 NOVEMBER 2026.",
      "ALL OTHER TERMS AND CONDITIONS REMAIN UNCHANGED.",
      "THIS AMENDMENT IS SUBJECT TO BENEFICIARY'S ACCEPTANCE.",
    ]],
    ["72Z", "Sender to Receiver Information", ["PLEASE ADVISE THE BENEFICIARY AND ADVISE US OF ACCEPTANCE OR REJECTION."]],
  ];
  let y = 732;
  for (const [tag, name, values] of fields) {
    text(p, `:${tag}:`, 50, y, f.monoBold, 9);
    text(p, name, 92, y, f.monoBold, 9);
    y -= 11;
    for (const v of values) for (const l of wrap(v, 78)) { text(p, l, 92, y, f.mono, 9); y -= 11; }
    y -= 5;
  }
  hline(p, 40, 555, y - 4);
  text(p, "END OF MESSAGE", 50, y - 18, f.monoBold, 8.5);
  footer(p, f, "LC-2026-001 / MT707 / amendment 1", 1, 1);
  return doc.save();
}

/* ─────────────────────────── Company documents ─────────────────────────── */

function companyHeader(p: PDFPage, f: Fonts, title: string, sub: string) {
  text(p, "AZAM TEXTILE LLC", 40, 800, f.bold, 14);
  text(p, "12 Bunyodkor Avenue, Chilanzar, Tashkent, Uzbekistan  |  +998 71 000 00 00  |  export@azamtextile.example", 40, 787, f.reg, 7.5, GRAY);
  p.drawRectangle({ x: 40, y: 748, width: 515, height: 28, color: INK });
  text(p, title, 52, 757, f.bold, 15, rgb(1, 1, 1));
  text(p, sub, 400, 758, f.reg, 8, rgb(0.85, 0.87, 0.95));
}

function partyBlock(p: PDFPage, f: Fonts, y: number, label: string, name: string, address: string): number {
  rect(p, 40, y - 30, 515, 40);
  kv(p, f, label, name, 50, y - 2, 175);
  text(p, address, 175, y - 15, f.reg, 8.5);
  return y - 46;
}

async function makeInvoice(): Promise<Uint8Array> {
  const { doc, f } = await newDoc("INV-045 Commercial Invoice");
  const p = doc.addPage(A4);
  companyHeader(p, f, "COMMERCIAL INVOICE", "Original 1 of 3");
  let y = 726;
  kv(p, f, "Invoice No.:", "INV-045", 50, y, 175);
  kv(p, f, "Invoice Date:", "17 NOV 2026", 340, y, 420);
  y -= 14;
  kv(p, f, "L/C No.:", "LC-2026-001", 50, y, 175);
  kv(p, f, "Issuing bank:", "Berliner Handelsbank AG", 340, y, 420);
  y -= 22;
  y = partyBlock(p, f, y, "Seller (Exporter):", "Azam Textile LLC", "12 Bunyodkor Avenue, Chilanzar, Tashkent, Uzbekistan");
  y = partyBlock(p, f, y, "Buyer (Applicant):", "Berlin Fashion GmbH", "Friedrichstrasse 100, 10117 Berlin, Germany");
  kv(p, f, "Terms of delivery:", "DAP BERLIN (INCOTERMS 2020)", 50, y, 175); y -= 14;
  kv(p, f, "Country of origin:", "UZBEKISTAN", 50, y, 175); y -= 14;
  kv(p, f, "Means of transport:", "BY TRUCK, TASHKENT - BERLIN", 50, y, 175); y -= 14;
  kv(p, f, "Currency:", "USD", 50, y, 175); y -= 22;

  // table
  const cols = [50, 80, 290, 360, 400, 480];
  const headers = ["No.", "Description of goods", "Quantity", "Unit", "Unit price (USD)", "Amount (USD)"];
  p.drawRectangle({ x: 40, y: y - 6, width: 515, height: 20, color: rgb(0.91, 0.94, 1) });
  headers.forEach((h, i) => text(p, h, cols[i], y, f.bold, 8.5));
  y -= 22;
  const row = ["1", "100% COTTON T-SHIRTS", "100 000", "PCS", "5.00", "500 000.00"];
  row.forEach((c, i) => text(p, c, cols[i], y, i === 1 ? f.bold : f.reg, 9));
  hline(p, 40, 555, y - 8);
  y -= 26;
  kv(p, f, "Total quantity:", "100 000 PCS", 290, y, 400); y -= 14;
  kv(p, f, "Total amount:", "USD 500 000.00", 290, y, 400); y -= 14;
  text(p, "SAY: US DOLLARS FIVE HUNDRED THOUSAND ONLY", 50, y, f.ital, 8.5); y -= 26;
  kv(p, f, "Shipping marks:", "BERLIN FASHION GMBH / LC-2026-001 / CTN 1-1000", 50, y, 175); y -= 30;

  rect(p, 300, y - 92, 255, 104);
  text(p, "For and on behalf of Azam Textile LLC", 310, y, f.reg, 8.5, GRAY);
  signatureScribble(p, 330, y - 30);
  stampCircle(p, f, 490, y - 44, ["AZAM TEXTILE", "LLC", "TASHKENT"]);
  kv(p, f, "Signature:", "SIGNED", 310, y - 62, 380);
  kv(p, f, "Company stamp:", "PRESENT", 310, y - 76, 380);
  text(p, "Authorized signatory: D. Karimova, Export Manager", 50, y - 76, f.reg, 8, GRAY);
  footer(p, f, "INV-045 / Commercial invoice", 1, 1);
  return doc.save();
}

async function makePackingList(pcs: 99 | 100): Promise<Uint8Array> {
  const v2 = pcs === 100;
  const { doc, f } = await newDoc(`PL-01 Packing List ${v2 ? "v2" : "v1"}`);
  const pages = [doc.addPage(A4), doc.addPage(A4), doc.addPage(A4)];
  pages.forEach((p, i) => {
    companyHeader(p, f, "PACKING LIST", v2 ? "Revised issue (v2)" : "Original issue");
    footer(p, f, `PL-01 / Packing list${v2 ? " / revised" : ""}`, i + 1, 3);
  });
  // page 1 — header & summary
  const p1 = pages[0];
  let y = 726;
  kv(p1, f, "Packing List No.:", "PL-01", 50, y, 175);
  kv(p1, f, "Date:", v2 ? "20 NOV 2026" : "17 NOV 2026", 340, y, 420);
  y -= 14;
  kv(p1, f, "Invoice No.:", "INV-045", 50, y, 175);
  y -= 22;
  y = partyBlock(p1, f, y, "Seller (Exporter):", "Azam Textile LLC", "12 Bunyodkor Avenue, Chilanzar, Tashkent, Uzbekistan");
  y = partyBlock(p1, f, y, "Buyer (Consignee):", "Berlin Fashion GmbH", "Friedrichstrasse 100, 10117 Berlin, Germany");
  kv(p1, f, "Description of goods:", "100% COTTON T-SHIRTS", 50, y, 175); y -= 14;
  kv(p1, f, "Means of transport:", "BY TRUCK, TASHKENT - BERLIN", 50, y, 175); y -= 24;
  text(p1, "SUMMARY", 50, y, f.bold, 10); y -= 6; hline(p1, 40, 555, y); y -= 14;
  kv(p1, f, "Total packages:", "1 000 CTN", 50, y, 175); y -= 14;
  kv(p1, f, "Total quantity:", "100 000 PCS", 50, y, 175); y -= 14;
  kv(p1, f, "Total net weight:", "20 000 KG", 50, y, 175); y -= 14;
  kv(p1, f, "Total gross weight:", "21 000 KG", 50, y, 175); y -= 14;
  text(p1, "Packing details by carton are given on page 3.", 50, y - 6, f.ital, 8.5, GRAY);
  if (v2) text(p1, "This revised issue replaces PL-01 dated 17 NOV 2026.", 50, y - 20, f.ital, 8.5, GRAY);

  // page 2 — marks & packing method (no numbers that the parser could confuse)
  const p2 = pages[1];
  y = 726;
  text(p2, "SHIPPING MARKS", 50, y, f.bold, 10); y -= 6; hline(p2, 40, 555, y); y -= 16;
  for (const l of ["BERLIN FASHION GMBH", "BERLIN, GERMANY", "LC-2026-001", "MADE IN UZBEKISTAN"]) { text(p2, l, 60, y, f.mono, 10); y -= 13; }
  y -= 12;
  text(p2, "PACKING METHOD", 50, y, f.bold, 10); y -= 6; hline(p2, 40, 555, y); y -= 16;
  for (const l of [
    "Each T-shirt folded and packed in an individual polybag.",
    "Polybags packed in five-ply export cartons, sealed with tape and strapped.",
    "Cartons loaded on a curtain-side truck, protected from moisture.",
  ]) { text(p2, l, 60, y, f.reg, 9); y -= 13; }

  // page 3 — packing details table (spec p.15: "99 PCS / CTN" on page 3)
  const p3 = pages[2];
  y = 726;
  text(p3, "PACKING DETAILS", 50, y, f.bold, 10); y -= 22;
  const cols = [50, 78, 228, 290, 372, 440, 500];
  const headers = ["No.", "Description", "Cartons", "PCS per carton", "Quantity", "Net (kg)", "Gross (kg)"];
  p3.drawRectangle({ x: 40, y: y - 6, width: 515, height: 20, color: rgb(0.91, 0.94, 1) });
  headers.forEach((h, i) => text(p3, h, cols[i], y, f.bold, 8.5));
  y -= 22;
  const row = ["1", "100% COTTON T-SHIRTS", "1 000 CTN", `${pcs} PCS / CTN`, "100 000 PCS", "20 000 KG", "21 000 KG"];
  row.forEach((c, i) => text(p3, c, cols[i], y, i === 3 ? f.bold : f.reg, 8.5));
  hline(p3, 40, 555, y - 8);
  y -= 30;
  kv(p3, f, "Total cartons:", "1 000 CTN", 290, y, 400); y -= 14;
  kv(p3, f, "Total pieces:", "100 000 PCS", 290, y, 400); y -= 40;
  rect(p3, 300, y - 60, 255, 74);
  text(p3, "For and on behalf of Azam Textile LLC", 310, y, f.reg, 8.5, GRAY);
  signatureScribble(p3, 330, y - 26);
  kv(p3, f, "Signature:", "SIGNED", 310, y - 48, 380);
  text(p3, "Warehouse: Chilanzar warehouse No. 2", 50, y - 48, f.reg, 8, GRAY);
  return doc.save();
}

async function makeCmr(): Promise<Uint8Array> {
  const { doc, f } = await newDoc("CMR-7781 Consignment note");
  const p = doc.addPage(A4);
  text(p, "CMR", 40, 798, f.bold, 22);
  text(p, "INTERNATIONAL CONSIGNMENT NOTE", 100, 806, f.bold, 11);
  text(p, "Lettre de voiture internationale  /  Convention CMR 1956", 100, 794, f.reg, 7.5, GRAY);
  kv(p, f, "CMR No.:", "CMR-7781", 400, 800, 450, 10);
  text(p, "Copy 1 - for sender", 400, 786, f.reg, 7.5, GRAY);
  hline(p, 40, 555, 776, 1.2, INK);

  const boxes: Array<{ h: number; lines: Array<[string, string]> }> = [
    { h: 44, lines: [["1. Sender (name, address, country):", "Azam Textile LLC"], ["", "12 Bunyodkor Avenue, Chilanzar, Tashkent, Uzbekistan"]] },
    { h: 44, lines: [["2. Consignee (name, address, country):", "Berlin Fashion GmbH"], ["", "Friedrichstrasse 100, 10117 Berlin, Germany"]] },
    { h: 30, lines: [["3. Place of delivery of the goods:", "BERLIN, GERMANY"]] },
    { h: 44, lines: [["4. Place of taking over the goods:", "TASHKENT, UZBEKISTAN"], ["    Date of taking over:", "18 NOV 2026"]] },
    { h: 30, lines: [["5. Documents attached:", "COMMERCIAL INVOICE INV-045, PACKING LIST PL-01"]] },
    { h: 30, lines: [["6. Marks and numbers:", "BERLIN FASHION GMBH / LC-2026-001 / CTN 1-1000"]] },
    { h: 30, lines: [["7. Number of packages:", "1 000"]] },
    { h: 30, lines: [["8. Method of packing:", "CARTONS"]] },
    { h: 30, lines: [["9. Nature of the goods:", "100% COTTON T-SHIRTS"]] },
    { h: 30, lines: [["11. Gross weight, kg:", "21 000 KG"]] },
    { h: 30, lines: [["13. Sender's instructions:", "DELIVER TO CONSIGNEE AT DESTINATION. DAP BERLIN."]] },
    { h: 44, lines: [["16. Carrier (name, address, country):", "Silk Road Trans LLC"], ["Vehicle registration No.:", "01 A 777 AA"]] },
    { h: 30, lines: [["21. Established in TASHKENT on:", "18 NOV 2026"]] },
  ];
  let y = 766;
  for (const b of boxes) {
    rect(p, 40, y - b.h, 515, b.h);
    let ly = y - 14;
    for (const [l, v] of b.lines) {
      if (l) text(p, l, 48, ly, f.reg, 8, GRAY);
      text(p, v, 240, ly, f.bold, 9);
      ly -= 14;
    }
    y -= b.h;
  }
  // signature boxes 22 / 23 / 24
  const bw = 515 / 3;
  const sh = 110;
  const titles = ["22. Signature and stamp of the sender", "23. Signature and stamp of the carrier", "24. Goods received"];
  titles.forEach((t, i) => {
    rect(p, 40 + i * bw, y - sh, bw, sh);
    text(p, t, 46 + i * bw, y - 12, f.reg, 7, GRAY);
  });
  signatureScribble(p, 60, y - 50);
  kv(p, f, "Sender signature:", "SIGNED", 46, y - 92, 120, 8);
  signatureScribble(p, 60 + bw, y - 50);
  stampCircle(p, f, 40 + bw + 120, y - 48, ["SILK ROAD", "TRANS LLC", "CARRIER"]);
  kv(p, f, "Carrier signature:", "SIGNED", 46 + bw, y - 92, 120 + bw, 8);
  kv(p, f, "Carrier stamp:", "PRESENT", 46 + bw, y - 104, 120 + bw, 8);
  text(p, "(to be completed at destination)", 46 + 2 * bw, y - 92, f.ital, 7.5, GRAY);
  footer(p, f, "CMR-7781 / international consignment note", 1, 1);
  return doc.save();
}

async function makeCo(): Promise<Uint8Array> {
  const { doc, f } = await newDoc("UZ-CO-2026-0457 Certificate of origin");
  const p = doc.addPage(A4);
  text(p, "CHAMBER OF COMMERCE AND INDUSTRY OF UZBEKISTAN", 40, 806, f.bold, 12);
  text(p, "Tashkent, Republic of Uzbekistan", 40, 793, f.reg, 8, GRAY);
  p.drawRectangle({ x: 40, y: 748, width: 515, height: 32, color: rgb(0.09, 0.73, 0.48) });
  text(p, "CERTIFICATE OF ORIGIN", 52, 759, f.bold, 16, rgb(1, 1, 1));
  kv(p, f, "Certificate No.:", "UZ-CO-2026-0457", 50, 730, 175);
  kv(p, f, "Date of issue:", "18 NOV 2026", 340, 730, 420);
  kv(p, f, "Issued by:", "Chamber of Commerce and Industry of Uzbekistan", 50, 716, 175);
  const boxes: Array<{ h: number; lines: Array<[string, string]> }> = [
    { h: 44, lines: [["1. Exporter:", "Azam Textile LLC"], ["", "12 Bunyodkor Avenue, Chilanzar, Tashkent, Uzbekistan"]] },
    { h: 44, lines: [["2. Consignee:", "Berlin Fashion GmbH"], ["", "Friedrichstrasse 100, 10117 Berlin, Germany"]] },
    { h: 30, lines: [["3. Country of origin:", "UZBEKISTAN"]] },
    { h: 30, lines: [["4. Means of transport and route:", "BY ROAD, TASHKENT - BERLIN"]] },
    { h: 30, lines: [["5. Description of goods:", "COTTON T-SHIRTS"]] },
    { h: 30, lines: [["6. Number of packages:", "1 000 CARTONS"]] },
    { h: 30, lines: [["7. Gross weight:", "21 000 KG"]] },
    { h: 30, lines: [["8. Invoice No. and date:", "INV-045 DATED 17 NOV 2026"]] },
  ];
  let y = 702;
  for (const b of boxes) {
    rect(p, 40, y - b.h, 515, b.h);
    let ly = y - 14;
    for (const [l, v] of b.lines) {
      if (l) text(p, l, 48, ly, f.reg, 8, GRAY);
      text(p, v, 220, ly, f.bold, 9);
      ly -= 14;
    }
    y -= b.h;
  }
  y -= 18;
  text(p, "9. CERTIFICATION", 48, y, f.bold, 9); y -= 14;
  for (const l of wrap("It is hereby certified, on the basis of control carried out, that the declaration by the exporter is correct and that the goods described above originate in the Republic of Uzbekistan.", 105)) {
    text(p, l, 48, y, f.reg, 8.5); y -= 12;
  }
  y -= 10;
  rect(p, 300, y - 92, 255, 100);
  text(p, "Authorized officer, CCI of Uzbekistan", 310, y - 4, f.reg, 8, GRAY);
  signatureScribble(p, 330, y - 32);
  stampCircle(p, f, 500, y - 40, ["CCI OF", "UZBEKISTAN", "TASHKENT"]);
  kv(p, f, "Signature:", "SIGNED", 310, y - 62, 380);
  kv(p, f, "Official stamp:", "PRESENT", 310, y - 76, 380);
  footer(p, f, "UZ-CO-2026-0457 / certificate of origin", 1, 1);
  return doc.save();
}

const README = `# Aniq — sample documents (fictional)

Generated by \`npx tsx scripts/make-samples.ts\` (\`npm run samples\`). All companies, banks, people and numbers are
fictional and match the reference deal LC-2026-001 from the product spec (pages 5–6) and \`src/lib/fixtures/lc2026001.ts\`.

| File | Document | Key values |
|---|---|---|
| LC-2026-001.pdf | SWIFT MT700 letter of credit (2 pages) | USD 500 000.00, EXACTLY 100 000 PCS @ USD 5.00, DAP BERLIN, latest shipment 2026-11-20, presentation 10 days, expiry 2026-12-04 Tashkent, 4 documents in 46A |
| LC-2026-001-AMD1.pdf | MT707 amendment No. 1 (2026-11-15) | latest shipment extended to 2026-11-25 — upload it to demo a *pending* amendment |
| INV-045.pdf | Commercial invoice | 100 000 PCS × 5.00 = USD 500 000.00, LC ref, signed & stamped |
| PL-01_v1.pdf | Packing list v1 (3 pages) | **1 000 CTN × 99 PCS / CTN** on page 3, but total 100 000 PCS — the error from the spec (rule 10) |
| PL-01_v2.pdf | Packing list v2 (revised 2026-11-20) | 1 000 CTN × 100 PCS / CTN = 100 000 PCS — closes the finding |
| CMR-7781.pdf | CMR consignment note | taken over Tashkent 2026-11-18, delivery Berlin, 1 000 cartons, gross 21 000 kg, carrier stamp present |
| CO-UZ-2026-0457.pdf | Certificate of origin (CCI of Uzbekistan) No. UZ-CO-2026-0457 | origin Uzbekistan, invoice INV-045, 1 000 cartons, 21 000 kg |

Demo flow: create a deal → upload LC-2026-001.pdf → upload INV-045, PL-01_v1, CMR-7781, CO-UZ-2026-0457 → run the check
(one packing discrepancy: 1 000 × 99 = 99 000 ≠ 100 000) → upload PL-01_v2.pdf as a new version of PL-01 → re-run → the
finding is closed. Upload LC-2026-001-AMD1.pdf to see how an unaccepted amendment blocks a final conclusion.

The PDFs have a real text layer, so the full flow works without an API key (text fallback in \`src/lib/ai/heuristics.ts\`).
Booleans are printed as words ("Signature: SIGNED", "Carrier stamp: PRESENT") so the fallback can read them.
`;

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const files: Array<[string, Promise<Uint8Array>]> = [
    ["LC-2026-001.pdf", makeLc()],
    ["LC-2026-001-AMD1.pdf", makeAmendment()],
    ["INV-045.pdf", makeInvoice()],
    ["PL-01_v1.pdf", makePackingList(99)],
    ["PL-01_v2.pdf", makePackingList(100)],
    ["CMR-7781.pdf", makeCmr()],
    ["CO-UZ-2026-0457.pdf", makeCo()],
  ];
  for (const [name, bytes] of files) {
    fs.writeFileSync(path.join(OUT, name), await bytes);
    console.log(`samples/${name}`);
  }
  fs.writeFileSync(path.join(OUT, "README.md"), README);
  console.log("samples/README.md");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
