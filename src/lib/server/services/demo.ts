import fs from "node:fs";
import path from "node:path";
import { extractText } from "@/lib/ai";
import { addDays } from "@/lib/engine";
import { referenceTerms, scenarioPL99 } from "@/lib/fixtures/lc2026001";
import type { Deal, DealMode, DocType, LcTerms, User } from "@/lib/types";
import { getDb } from "../db";
import { getDeal, insertDeal } from "../repos/deals";
import { insertDoc, insertFacts } from "../repos/documents";
import { insertLc } from "../repos/lc";
import { listTasks, updateTask } from "../repos/tasks";
import { getSettings } from "../repos/users";
import { storeFile } from "../storage";
import { newId, nowIso, projectRoot, today } from "../util";
import { runCheck } from "./checks";
import { tickOrg } from "./notifications";
import { regenerateRoadmap } from "./roadmap";
import { docName } from "./texts";

function samplePath(names: string[]): string | null {
  const dir = path.join(projectRoot(), "samples");
  for (const n of names) {
    const p = path.join(dir, n);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** Sample file names for a seeded document (the CO sample is named by its file id, not its printed number). */
function sampleNames(docType: DocType, label: string, version: number): string[] {
  const names = [`${label}_v${version}.pdf`, `${label}.pdf`];
  if (docType === "CERT_ORIGIN") {
    const m = label.match(/(\d{4}-\d{3,})$/);
    if (m) names.push(`CO-UZ-${m[1]}.pdf`);
    try {
      const co = fs.readdirSync(path.join(projectRoot(), "samples")).find((f) => /^CO-.*\.pdf$/i.test(f));
      if (co) names.push(co);
    } catch {
      /* no samples dir */
    }
  }
  return names;
}

/** Real sample PDF if present (npm run samples), else a small text placeholder. */
function loadFile(names: string[], placeholder: string): { buffer: Buffer; filename: string; mime: string } {
  const p = samplePath(names);
  if (p) return { buffer: fs.readFileSync(p), filename: path.basename(p), mime: "application/pdf" };
  return { buffer: Buffer.from(placeholder, "utf8"), filename: names[0].replace(/\.pdf$/i, ".txt"), mime: "text/plain" };
}

/** Text layer of a seeded file (for the document viewer). Never throws. */
async function textOf(f: { buffer: Buffer; filename: string; mime: string }): Promise<{ pages: string[]; count: number | null }> {
  if (f.mime === "text/plain") return { pages: [f.buffer.toString("utf8")], count: 1 };
  try {
    const t = await extractText({ buffer: f.buffer, mimeType: f.mime, filename: f.filename });
    return { pages: t.pages, count: t.pageCount || t.pages.length || null };
  } catch {
    return { pages: [], count: null };
  }
}

function lcText(t: LcTerms): string {
  const lines = [
    `DOCUMENTARY CREDIT (demo, fictional data)`,
    `20: DOCUMENTARY CREDIT NUMBER: ${t.lcNumber ?? ""}`,
    `31C: DATE OF ISSUE: ${t.issueDate ?? ""}`,
    `40E: APPLICABLE RULES: ${t.applicableRules ?? ""}`,
    `31D: DATE AND PLACE OF EXPIRY: ${t.expiryDate ?? ""} ${t.expiryPlace ?? ""}`,
    `50: APPLICANT: ${t.applicant?.name ?? ""} ${t.applicant?.address ?? ""}`,
    `59: BENEFICIARY: ${t.beneficiary?.name ?? ""} ${t.beneficiary?.address ?? ""}`,
    `32B: CURRENCY CODE, AMOUNT: ${t.currency ?? ""} ${t.amount ?? ""}`,
    `43P: PARTIAL SHIPMENTS: ${t.partialShipments ?? ""}`,
    `43T: TRANSHIPMENT: ${t.transhipment ?? ""}`,
    `44A: PLACE OF TAKING IN CHARGE: ${t.placeOfReceipt ?? ""}`,
    `44B: PLACE OF FINAL DESTINATION: ${t.placeOfDelivery ?? ""}`,
    `44C: LATEST DATE OF SHIPMENT: ${t.latestShipmentDate ?? ""}`,
    `45A: DESCRIPTION OF GOODS: ${t.goodsDescription ?? ""} ${t.incoterms ?? ""}`,
    `46A: DOCUMENTS REQUIRED:`,
    ...(t.requiredDocuments ?? []).map((r, i) => `  ${i + 1}. ${r.description}`),
    `47A: ADDITIONAL CONDITIONS:`,
    ...(t.additionalConditions ?? []).map((c, i) => `  ${i + 1}. ${c.text}`),
    `48: PERIOD FOR PRESENTATION: ${t.presentationPeriodDays ?? ""} DAYS AFTER THE DATE OF SHIPMENT`,
  ];
  return lines.join("\n") + "\n";
}

async function addLcDocument(user: User, deal: Deal, terms: LcTerms, preferSample: boolean): Promise<string> {
  const label = terms.lcNumber ?? "LC";
  const f = preferSample
    ? loadFile([`${label}.pdf`], lcText(terms))
    : { buffer: Buffer.from(lcText(terms), "utf8"), filename: `${label}.txt`, mime: "text/plain" };
  const { sha256, size } = storeFile(user.orgId, f.buffer);
  const text = await textOf(f);
  const doc = insertDoc({
    dealId: deal.id,
    orgId: user.orgId,
    docType: "LC",
    documentKey: newId("dk_"),
    label,
    version: 1,
    previousVersionId: null,
    filename: f.filename,
    mimeType: f.mime,
    sizeBytes: size,
    sha256,
    pages: text.count,
    issuer: terms.issuingBank,
    source: "seed",
    status: "ready",
    statusMessage: null,
    extractor: "seed",
    superseded: false,
    createdBy: user.id,
    textPages: text.pages,
  });
  insertLc({ dealId: deal.id, documentVersionId: doc.id, terms, confirmed: true, confirmedBy: user.id });
  return doc.id;
}

/**
 * The org's latest demo deal of this kind that is still as seeded: it has seeded documents and nothing the user
 * added (no upload, no attached draft). Lets the demo buttons reopen the same example instead of cluttering /deals
 * with copies; once the user has worked in it (e.g. uploaded PL v2), the next demo click starts a clean one.
 */
export function findPristineDemo(user: User, kind: DealMode): Deal | null {
  const row = getDb()
    .prepare(
      `SELECT d.id FROM deals d
        WHERE d.org_id = ? AND d.mode = ?
          AND EXISTS (SELECT 1 FROM document_versions v WHERE v.deal_id = d.id AND v.source = 'seed')
          AND NOT EXISTS (SELECT 1 FROM document_versions v WHERE v.deal_id = d.id AND v.source <> 'seed')
        ORDER BY d.created_at DESC LIMIT 1`,
    )
    .get(user.orgId, kind) as { id: string } | undefined;
  return row ? getDeal(row.id) : null;
}

const PRE_SHIPMENT = new Set(["lc_review", "amendment", "production", "certificate", "transport_booking", "document_prep", "shipment", "transport_doc"]);

/** "check" demo: LC-2026-001 from the spec + INV, PL-01 v1 (99 PCS/CTN), CMR, CO; initial check run. */
export async function createCheckDemo(user: User): Promise<Deal> {
  const terms = referenceTerms();
  const lang = getSettings(user.id).lang;
  const deal = insertDeal({
    orgId: user.orgId,
    title: [terms.lcNumber, terms.applicant?.name].filter(Boolean).join(" · ") || "LC-2026-001",
    titleAuto: false,
    mode: "check",
    lcNumber: terms.lcNumber,
    reportLanguage: lang,
    transportMode: terms.transportMode ?? "road",
    bankName: "KDB Bank Uzbekistan",
    bankRole: "nominated",
    plannedPresentationDate: "2026-11-20",
    plannedShipmentDate: null,
    createdBy: user.id,
  });
  await addLcDocument(user, deal, terms, true);

  const now = nowIso();
  for (const d of scenarioPL99()) {
    const f = loadFile(
      sampleNames(d.docType, d.label, d.version),
      `${docName(d.docType as DocType, "en")} ${d.label} v${d.version} (demo placeholder — fictional data)\n` +
        d.facts.map((x) => `${x.field}${x.itemKey ? `[${x.itemKey}]` : ""}: ${x.rawText ?? String(x.value ?? "")}`).join("\n") +
        "\n",
    );
    const { sha256, size } = storeFile(user.orgId, f.buffer);
    const text = await textOf(f);
    const doc = insertDoc({
      dealId: deal.id,
      orgId: user.orgId,
      docType: d.docType,
      documentKey: newId("dk_"),
      label: d.label,
      version: d.version,
      previousVersionId: null,
      filename: f.filename,
      mimeType: f.mime,
      sizeBytes: size,
      sha256,
      pages: text.count,
      issuer: null,
      source: "seed",
      status: "ready",
      statusMessage: null,
      extractor: "seed",
      superseded: false,
      createdBy: user.id,
      textPages: text.pages,
    });
    insertFacts(
      doc.id,
      d.facts.map((x) => ({
        field: x.field,
        itemKey: x.itemKey,
        valueType: x.valueType,
        rawText: x.rawText,
        value: x.value,
        unit: x.unit,
        page: x.page,
        bbox: x.bbox,
        quote: x.quote,
        confidence: x.confidence,
        status: x.status,
        source: x.source ?? "seed",
        confirmedBy: x.status === "confirmed" ? user.id : null,
        confirmedAt: x.status === "confirmed" ? now : null,
        note: x.note ?? null,
      })),
    );
  }

  await regenerateRoadmap(deal.id, { ai: false });
  // historical scenario (spec, November 2026): documents exist and goods are shipped, so preparation steps are done;
  // past milestones are closed too, so the demo does not flood the user with "overdue" reminders
  const t0 = today();
  for (const t of listTasks(deal.id)) {
    if (t.status !== "done" && t.dueDate && (PRE_SHIPMENT.has(t.kind) ? t.dueDate <= t0 : t.dueDate < t0)) {
      updateTask(t.id, { status: "done", completedAt: now });
    }
  }
  await runCheck(deal, user.id, null);
  await tickOrg(user.orgId);
  return deal;
}

/** "roadmap" demo: the same LC with dates relative to today (shipment in 10 days); no shipping documents yet. */
export async function createRoadmapDemo(user: User): Promise<Deal> {
  const t0 = today();
  const base = referenceTerms();
  const terms: LcTerms = {
    ...base,
    // Issued yesterday: the "review LC terms" task (issue + 3 days) is not already overdue on a fresh demo.
    issueDate: addDays(t0, -1),
    latestShipmentDate: addDays(t0, 10),
    expiryDate: addDays(t0, 30),
    presentationPeriodDays: 10,
    sources: {},
  };
  const lang = getSettings(user.id).lang;
  const deal = insertDeal({
    orgId: user.orgId,
    title: [terms.lcNumber, terms.applicant?.name].filter(Boolean).join(" · ") || "LC",
    titleAuto: false,
    mode: "roadmap",
    lcNumber: terms.lcNumber,
    reportLanguage: lang,
    transportMode: terms.transportMode ?? "road",
    bankName: "KDB Bank Uzbekistan",
    bankRole: "nominated",
    plannedPresentationDate: null,
    plannedShipmentDate: null,
    createdBy: user.id,
  });
  await addLcDocument(user, deal, terms, false);
  await regenerateRoadmap(deal.id);
  await tickOrg(user.orgId);
  return deal;
}
