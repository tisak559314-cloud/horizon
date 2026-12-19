/**
 * Structured-output schemas must stay inside the API's compile limits, otherwise every call fails with a 400 and the
 * app silently falls back to the text layer (CF-2: LcSchema had 33 union-typed params, the limit is 16).
 * The JSON is built exactly like the SDK does it (betaZodOutputFormat).
 */
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  amendmentWireToAi, AmendmentWireSchema, ClassifySchema, DraftNotesSchema, factsSchema, lcWireToAi, LcWireSchema, RoadmapSchema,
  SummarySchema, type AmendmentWire, type LcWire,
} from "../schemas";
import { DOC_FIELDS } from "../util";

type Json = Record<string, unknown>;

function stats(schema: z.ZodType) {
  const json = betaZodOutputFormat(schema as never).schema as Json;
  let unions = 0;
  let optional = 0;
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const n = node as Json;
    if (n.properties && typeof n.properties === "object") {
      const req = new Set((n.required as string[] | undefined) ?? []);
      for (const [k, v] of Object.entries(n.properties as Json)) {
        const p = v as Json;
        if (Array.isArray(p.type) || Array.isArray(p.anyOf)) unions++;
        if (!req.has(k)) optional++;
      }
    }
    for (const v of Object.values(n)) walk(v);
  };
  walk(json);
  const text = JSON.stringify(json);
  return { unions, optional, refs: /\$ref|\$defs/.test(text) };
}

const ALL: Array<[string, z.ZodType]> = [
  ["ClassifySchema", ClassifySchema],
  ["LcWireSchema", LcWireSchema],
  ["AmendmentWireSchema", AmendmentWireSchema],
  ["SummarySchema", SummarySchema],
  ["RoadmapSchema", RoadmapSchema],
  ["DraftNotesSchema", DraftNotesSchema],
  ...Object.entries(DOC_FIELDS).map(([t, f]) => [`factsSchema(${t})`, factsSchema(f!)] as [string, z.ZodType]),
];

describe("structured-output schema limits", () => {
  it.each(ALL)("%s: ≤16 union params, ≤24 optional params", (_name, schema) => {
    const s = stats(schema);
    expect(s.unions).toBeLessThanOrEqual(16);
    expect(s.optional).toBeLessThanOrEqual(24);
  });

  it("LC and amendment schemas: no union-typed params and no $ref (the shape verified against the live API)", () => {
    for (const schema of [LcWireSchema, AmendmentWireSchema]) {
      expect(stats(schema)).toEqual({ unions: 0, optional: 0, refs: false });
    }
  });
});

describe("sentinel mapping", () => {
  const wire: LcWire = {
    lcNumber: " LC-1 ", formOfCredit: "", issueDate: "2026-11-02", applicableRules: "", issuingBank: "", advisingBank: "", nominatedBank: "",
    exporterBankRole: "unknown",
    applicant: { name: "A", address: "", country: "" },
    beneficiary: { name: "", address: "", country: "" },
    currency: "USD", amount: 500000, amountQualifier: "about", amountTolerancePct: { plus: 10, minus: 10 },
    goodsDescription: "", quantity: -1, quantityUnit: "", quantityQualifier: "none", quantityTolerancePct: { plus: -1, minus: -1 },
    unitPrice: 0.5, incoterms: "", partialShipments: "none", transhipment: "allowed", transportMode: "none",
    placeOfReceipt: "", portOfLoading: "", portOfDischarge: "", placeOfDelivery: "", latestShipmentDate: "", presentationPeriodDays: 21,
    expiryDate: "", expiryPlace: "", paymentTerms: "sight", deferredDays: -1, previouslyDrawnAmount: 0,
    requiredDocuments: [{ docType: "INVOICE", description: "INVOICE", originals: 3, copies: -1, issuer: "", mustReference: [], mustBeSigned: "no", page: -1 }],
    additionalConditions: [{ text: "X", kind: "other", page: 2 }],
    charges: "",
    evidence: [{ field: "amount", quote: "32B", page: -1 }],
    unreadable: [],
  };

  it("maps LC sentinels to null and keeps real values (0 stays 0)", () => {
    const ai = lcWireToAi(wire);
    expect(ai.lcNumber).toBe("LC-1");
    expect(ai.formOfCredit).toBeNull();
    expect(ai.applicant).toEqual({ name: "A", address: null, country: null });
    expect(ai.amountQualifier).toBe("about");
    expect(ai.amountTolerancePct).toEqual({ plus: 10, minus: 10 });
    expect(ai.quantity).toBeNull();
    expect(ai.quantityQualifier).toBeNull();
    expect(ai.quantityTolerancePct).toBeNull();
    expect(ai.partialShipments).toBeNull();
    expect(ai.transhipment).toBe("allowed");
    expect(ai.transportMode).toBeNull();
    expect(ai.latestShipmentDate).toBeNull();
    expect(ai.presentationPeriodDays).toBe(21);
    expect(ai.deferredDays).toBeNull();
    expect(ai.previouslyDrawnAmount).toBe(0);
    expect(ai.requiredDocuments[0]).toMatchObject({ copies: null, issuer: null, mustBeSigned: false, page: null, originals: 3 });
    expect(ai.evidence[0].page).toBeNull();
    expect(ai.charges).toBeNull();
  });

  it("keeps only the amendment values that change", () => {
    const w: AmendmentWire = {
      number: 1, date: "2026-11-15", lcNumber: "", text: "EXTENDED",
      changes: {
        latestShipmentDate: "2026-11-25", expiryDate: "", expiryPlace: "", amount: -1, currency: "", quantity: -1, unitPrice: -1,
        presentationPeriodDays: -1, goodsDescription: "", incoterms: "", placeOfReceipt: "", placeOfDelivery: "", portOfLoading: "",
        portOfDischarge: "", partialShipments: "unchanged", transhipment: "allowed",
      },
    };
    const ai = amendmentWireToAi(w);
    expect(ai.lcNumber).toBeNull();
    const changed = Object.fromEntries(Object.entries(ai.changes).filter(([, v]) => v !== null));
    expect(changed).toEqual({ latestShipmentDate: "2026-11-25", transhipment: "allowed" });
  });
});
