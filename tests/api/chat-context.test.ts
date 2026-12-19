/** AI-5: the chat context speaks the user's language; CRIT-3: bank fee notes in the deal's report language. */
import { beforeAll, describe, expect, it } from "vitest";
import * as register from "@/app/api/auth/register/route";
import * as demo from "@/app/api/deals/demo/route";
import { parseChatContext } from "@/lib/ai/chat";
import { getDeal } from "@/lib/server/repos/deals";
import { buildChatContext, feesForDeal } from "@/lib/server/services/chat";
import type { Deal } from "@/lib/types";
import { Client, uniqueEmail } from "./helpers";

const c = new Client();
let deal: Deal;

beforeAll(async () => {
  await c.call(register.POST, "POST", "/api/auth/register", { body: { email: uniqueEmail("chat"), password: "secret123", name: "Chat", orgName: "Chat LLC" } });
  const r = await c.call(demo.POST, "POST", "/api/deals/demo", { body: { kind: "check" } });
  expect(r.status).toBe(201);
  deal = getDeal(r.json.deal.id)!;
}, 60_000);

describe("chat context language (AI-5)", () => {
  it("uz: no English rule / days / hard-deadline tokens; localized weekday; still parsed by the demo answer", () => {
    const ctx = buildChatContext(deal, "uz");
    expect(ctx).toContain("10-qoida");
    expect(ctx).not.toMatch(/\] rule \d+/);
    expect(ctx).not.toMatch(/\(-?\d+ days\)/);
    expect(ctx).not.toContain("[hard deadline]");
    expect(ctx).toMatch(/DEADLINE DATES: .*lastPresentationDay=\d{2}\.\d{2}\.\d{4} \(\S+\)/);
    expect(ctx).not.toMatch(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/);
    const p = parseChatContext(ctx);
    expect(p.findings.some((f) => f.rule === "10")).toBe(true);
    const dated = p.tasks.filter((t) => t.date);
    expect(dated.length).toBeGreaterThan(0);
    expect(dated.every((t) => typeof t.days === "number")).toBe(true);
  });

  it("ru: «правило 10», «через N дн.» / «жёсткий срок»", () => {
    const ctx = buildChatContext(deal, "ru");
    expect(ctx).toContain("правило 10");
    expect(ctx).not.toMatch(/\d+ days\b/);
    expect(parseChatContext(ctx).findings[0]?.rule).toBe("10");
  });

  it("en keeps English wording", () => {
    const ctx = buildChatContext(deal, "en");
    expect(ctx).toContain("rule 10");
    expect(ctx).not.toMatch(/[А-Яа-яЁё]{3,} дн\./);
  });
});

describe("bank fees language (CRIT-3)", () => {
  it("notes follow the deal's report language", () => {
    const en = feesForDeal({ ...deal, reportLanguage: "en" });
    expect(en.estimates.length).toBeGreaterThan(0);
    for (const e of en.estimates) expect(`${e.note ?? ""} ${e.formula ?? ""}`).not.toMatch(/[А-Яа-яЁё]/);
    const uz = feesForDeal({ ...deal, reportLanguage: "uz" });
    expect(uz.estimates.some((e) => /so'm|BHM|bank/i.test(`${e.note ?? ""} ${e.formula ?? ""}`))).toBe(true);
  });
});
