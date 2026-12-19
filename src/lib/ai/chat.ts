/**
 * Per-deal AI chat. Streams UTF-8 text. Context (deal summary) is built by the backend and treated as untrusted data.
 * Mock / no-key mode streams a deterministic answer built from the context (open findings, next deadlines).
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Lang } from "@/lib/types";
import { aiEnabled, FALLBACK_BETA, getClient, modelName, UNTRUSTED_DATA_RULES, type BetaMessageParam } from "./client";
import { diffDays } from "@/lib/engine/dates";
import { L } from "./util";

type ChatMessage = { role: "user" | "assistant"; content: string };

const APOLOGY: Record<Lang, string> = {
  ru: "\n\nИзвините, ИИ-ассистент сейчас недоступен. Попробуйте ещё раз чуть позже.",
  uz: "\n\nKechirasiz, SI yordamchisi hozir mavjud emas. Birozdan keyin qayta urinib ko'ring.",
  en: "\n\nSorry, the AI assistant is unavailable right now. Please try again a bit later.",
};
const REFUSAL: Record<Lang, string> = {
  ru: "\n\nИзвините, на этот вопрос я ответить не могу. Спросите о документах, сроках или расхождениях по этой сделке.",
  uz: "\n\nKechirasiz, bu savolga javob bera olmayman. Ushbu bitim bo'yicha hujjatlar, muddatlar yoki nomuvofiqliklar haqida so'rang.",
  en: "\n\nSorry, I can't answer that. Ask about this deal's documents, deadlines or discrepancies.",
};
const BANK: Record<Lang, string> = {
  ru: "Окончательное решение о соответствии документов принимает банк.",
  uz: "Hujjatlar muvofiqligi bo'yicha yakuniy qarorni bank qabul qiladi.",
  en: "The bank makes the final decision on documentary compliance.",
};

const CITE: Record<Lang, string> = {
  ru: "«правило 10, PL-01 v1»",
  uz: "«10-qoida, PL-01 v1»",
  en: "\"rule 10, PL-01 v1\"",
};

function systemPrompt(context: string, lang: Lang): string {
  const langName = { ru: "Russian", uz: "Uzbek (Latin script)", en: "English" }[lang];
  return [
    "You are Aniq's assistant for ONE documentary letter of credit deal of an Uzbek exporter.",
    `Answer in ${langName} unless the user clearly writes in another language. Plain words, short: at most 8 sentences or a short list.`,
    "Answer only about this deal, using the data in <deal_context>. If something is not in the context, say so and suggest what to upload or check — do not guess.",
    `When you mention a problem, cite the rule number and document label in ${langName}: ${CITE[lang]}.`,
    `Write every word in ${langName}. Never copy English words, abbreviations or field names (rule, days, daysLeft, latestShipment…) from the context into a non-English answer; translate them. Dates as DD.MM.YYYY, weekday names in ${langName}.`,
    "Copy numbers and dates from the context; do not recompute money or deadlines. Never advise changing a number in a document to match the LC — a corrected document must be issued as a new version.",
    "When the topic is compliance or payment, remind that the bank makes the final decision. Never promise payment.",
    "",
    UNTRUSTED_DATA_RULES,
    "",
    `<deal_context>\n${context.slice(0, 60000)}\n</deal_context>`,
  ].join("\n");
}

function normalizeMessages(messages: ChatMessage[]): BetaMessageParam[] {
  const cleaned = messages
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-20)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  while (cleaned.length && cleaned[0].role !== "user") cleaned.shift();
  // the API needs the conversation to end with a user turn (no assistant prefill on Opus 5.5)
  while (cleaned.length && cleaned[cleaned.length - 1].role !== "user") cleaned.pop();
  return cleaned;
}

/* ───────────── demo mode (no API key): a short, human answer built from the deal context ───────────── */

interface CtxFinding {
  status: "discrepancy" | "needs_review";
  rule: string;
  title: string;
  message: string;
  action: string | null;
}
interface CtxTask {
  title: string;
  date: string | null; // DD.MM.YYYY
  days: number | null;
  hard: boolean;
}
/** What the demo answer reads from the context made by the server (`buildChatContext`). */
export interface ParsedChatContext {
  structured: boolean;
  title: string | null;
  today: string | null; // DD.MM.YYYY
  lcMissing: boolean;
  lcNumber: string | null;
  currency: string | null;
  amount: number | null;
  latestShipment: string | null;
  expiry: string | null;
  basis: string | null;
  uploaded: string[];
  missing: string[] | null;
  pendingAmendments: string | null;
  check: { date: string; stale: boolean; ok: number; discrepancy: number; needsReview: number } | null;
  findings: CtxFinding[];
  finalLine: string | null;
  tasks: CtxTask[];
}

const DMY_RE = /^(\d{2})\.(\d{2})\.(\d{4})$/;
const dmyToIso = (dmy: string | null): string | null => {
  const m = dmy ? DMY_RE.exec(dmy) : null;
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

/** Parses the compact context lines (DEAL:, LC …, MISSING …, LATEST CHECK …, OPEN TASKS …). Exported for tests. */
export function parseChatContext(context: string): ParsedChatContext {
  const c: ParsedChatContext = {
    structured: false,
    title: null,
    today: null,
    lcMissing: false,
    lcNumber: null,
    currency: null,
    amount: null,
    latestShipment: null,
    expiry: null,
    basis: null,
    uploaded: [],
    missing: null,
    pendingAmendments: null,
    check: null,
    findings: [],
    finalLine: null,
    tasks: [],
  };
  let section = "";
  for (const raw of context.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("- ")) {
      const item = line.slice(2).trim();
      if (section === "CHECK") {
        // "rule 10" / "правило 10" / "10-qoida" (the context cites rules in the chat language)
        const m = /^\[(discrepancy|needs_review)\] (?:(?:rule|правило) (\d+)|(\d+)-qoida): (.*?) — (.*?)(?: \| action: (.*))?$/.exec(item);
        if (m) c.findings.push({ status: m[1] as CtxFinding["status"], rule: m[2] ?? m[3], title: m[4], message: m[5], action: m[6] ?? null });
      } else if (section === "TASKS") {
        const HARD_RE = / \[(?:hard deadline|жёсткий срок|qat'iy muddat)\]$/;
        const hard = HARD_RE.test(item);
        const body = item.replace(HARD_RE, "");
        // "Title — 27.11.2026 (через 3 дн.)" in any language; days come from today and the date, not from the words
        const m = /^(.*?) — (\d{2}\.\d{2}\.\d{4})(?: \(([^)]*)\))?$/.exec(body);
        if (m) {
          const todayIso = dmyToIso(c.today);
          const dueIso = dmyToIso(m[2]);
          const legacy = m[3] ? /^(-?\d+) days$/.exec(m[3]) : null;
          const days = legacy ? Number(legacy[1]) : todayIso && dueIso ? diffDays(todayIso, dueIso) : null;
          c.tasks.push({ title: m[1], date: m[2], days, hard });
        } else {
          c.tasks.push({ title: body, date: null, days: null, hard });
        }
      }
      continue;
    }
    let m: RegExpExecArray | null;
    if ((m = /^DEAL: (.*?)(?: \| |$)/.exec(line))) {
      c.structured = true;
      c.title = m[1];
      c.today = /today=(\d{2}\.\d{2}\.\d{4})/.exec(line)?.[1] ?? null;
      section = "";
    } else if (/^LC: not uploaded/.test(line)) {
      c.structured = true;
      c.lcMissing = true;
      section = "";
    } else if ((m = /^LC (\S+) \(([^)]*)\): (.*)$/.exec(line))) {
      c.structured = true;
      c.lcNumber = m[1] === "?" ? null : m[1];
      const am = /^([A-Z]{3})? ?(\d+(?:\.\d+)?)/.exec(m[3]);
      if (am) {
        c.currency = am[1] ?? null;
        c.amount = Number(am[2]);
      }
      c.latestShipment = /latestShipment=(\d{2}\.\d{2}\.\d{4})/.exec(m[3])?.[1] ?? null;
      c.expiry = /expiry=(\d{2}\.\d{2}\.\d{4})/.exec(m[3])?.[1] ?? null;
      section = "";
    } else if ((m = /^PENDING \(not accepted\) AMENDMENTS: (.*)$/.exec(line))) {
      c.pendingAmendments = m[1];
      section = "";
    } else if ((m = /^DEADLINES: (.*)$/.exec(line))) {
      c.basis = m[1];
      section = "";
    } else if ((m = /^UPLOADED DOCUMENTS: (.*)$/.exec(line))) {
      c.uploaded = m[1] === "none" ? [] : m[1].split("; ");
      section = "";
    } else if ((m = /^MISSING REQUIRED DOCUMENTS: (.*)$/.exec(line))) {
      c.missing = m[1] === "none" ? [] : m[1].split(", ");
      section = "";
    } else if ((m = /^LATEST CHECK \((\d{4}-\d{2}-\d{2})(, STALE[^)]*)?\): ok=(\d+), discrepancy=(\d+), needs_review=(\d+)/.exec(line))) {
      c.check = { date: m[1], stale: !!m[2], ok: Number(m[3]), discrepancy: Number(m[4]), needsReview: Number(m[5]) };
      section = "CHECK";
    } else if ((m = /^FINAL LINE: (.*)$/.exec(line))) {
      c.finalLine = m[1];
      section = "";
    } else if (line.startsWith("OPEN TASKS:")) {
      section = "TASKS";
    } else if (/^[A-Z][A-Z ()]+:/.test(line)) {
      section = "";
    }
  }
  return c;
}

export type ChatIntent = "prepare" | "deadline" | "findings" | "summary";

/** Which of the three starter questions (or none) the user asked — ru / uz / en wording. Exported for tests. */
export function chatIntent(question: string): ChatIntent {
  const s = question.toLowerCase();
  if (/подготов|не хватает|недостает|недостаёт|prepare|missing|tayyorla|yetishma/.test(s)) return "prepare";
  if (/расхожд|объясн|ошибк|замечан|не так|проблем|discrep|explain|issue|problem|wrong|nomuvofiq|tushuntir|xato|muammo/.test(s)) return "findings";
  if (/успе|срок|подат|подач|опозд|когда|deadline|in time|on time|late|when|ulgur|muddat|qachon|kechik|topshir|vaqtida/.test(s)) return "deadline";
  if (/нужн|документ|need|document|kerak|hujjat/.test(s)) return "prepare";
  return "summary";
}

const fmtNum = (n: number, lang: Lang) => new Intl.NumberFormat(lang === "en" ? "en-US" : "ru-RU", { maximumFractionDigits: 2 }).format(n);

function inDays(days: number, lang: Lang): string {
  if (days === 0) return L(lang, { ru: "сегодня", uz: "bugun", en: "today" });
  if (days < 0) return L(lang, { ru: `просрочено на ${-days} дн.`, uz: `${-days} kun kechikdi`, en: `${-days} days overdue` });
  return L(lang, { ru: `через ${days} дн.`, uz: `${days} kundan keyin`, en: `in ${days} days` });
}

const taskLine = (t: CtxTask, lang: Lang) => `• ${t.date} — ${t.title}${t.days !== null ? ` (${inDays(t.days, lang)})` : ""}`;

function datedTasks(c: ParsedChatContext): CtxTask[] {
  return c.tasks.filter((t) => t.date && t.days !== null).sort((a, b) => (a.days ?? 0) - (b.days ?? 0));
}

/** LC dates as bullet lines when there are no open dated tasks. */
function lcDateLines(c: ParsedChatContext, lang: Lang): string[] {
  const out: string[] = [];
  if (c.latestShipment) out.push(`• ${c.latestShipment} — ${L(lang, { ru: "последний день отгрузки", uz: "oxirgi jo'natish kuni", en: "latest shipment date" })}`);
  if (c.expiry) out.push(`• ${c.expiry} — ${L(lang, { ru: "аккредитив истекает", uz: "akkreditiv muddati tugaydi", en: "the LC expires" })}`);
  return out;
}

const NO_LC: Record<Lang, string> = {
  ru: "Аккредитив ещё не загружен. Загрузите его — составлю список документов и посчитаю сроки.",
  uz: "Akkreditiv hali yuklanmagan. Uni yuklang — hujjatlar ro'yxati va muddatlarni hisoblab beraman.",
  en: "The letter of credit is not uploaded yet. Upload it and I will list the documents and count the deadlines.",
};

function answerPrepare(c: ParsedChatContext, lang: Lang): string[] {
  const out: string[] = [];
  const missing = c.missing ?? [];
  if (missing.length) {
    out.push(L(lang, { ru: `**Не хватает документов: ${missing.length}**`, uz: `**Yetishmayotgan hujjatlar: ${missing.length}**`, en: `**Missing documents: ${missing.length}**` }));
    out.push(missing.map((d) => `• ${d}`).join("\n"));
  } else {
    out.push(
      L(lang, {
        ru: `**Все документы из аккредитива загружены** (${c.uploaded.length}).`,
        uz: `**Akkreditivdagi barcha hujjatlar yuklangan** (${c.uploaded.length}).`,
        en: `**All documents the LC asks for are uploaded** (${c.uploaded.length}).`,
      }),
    );
  }
  const open = c.check ? c.check.discrepancy + c.check.needsReview : 0;
  if (open > 0)
    out.push(
      L(lang, {
        ru: `Открытых замечаний после сверки: ${open}. Их нужно закрыть до подачи — спросите «Объясни расхождения».`,
        uz: `Tekshiruvdan keyin ochiq izohlar: ${open}. Ularni topshirishdan oldin yopish kerak — «Nomuvofiqliklarni tushuntir» deb so'rang.`,
        en: `Open issues after the check: ${open}. Close them before presenting — ask “Explain the discrepancies”.`,
      }),
    );
  else if (!c.check && c.uploaded.length)
    out.push(L(lang, { ru: "Сверки ещё не было — запустите её, когда документы готовы.", uz: "Hali tekshiruv bo'lmagan — hujjatlar tayyor bo'lgach, uni ishga tushiring.", en: "No check yet — run it once the documents are ready." }));
  const todayIso = dmyToIso(c.today);
  const expiryIso = dmyToIso(c.expiry);
  if (todayIso && expiryIso && diffDays(todayIso, expiryIso) < 0)
    out.push(
      L(lang, {
        ru: `Аккредитив истёк ${c.expiry} — до подачи нужно продлить срок через изменение аккредитива.`,
        uz: `Akkreditiv muddati ${c.expiry} da tugagan — topshirishdan oldin akkreditivni o'zgartirib, muddatni uzaytirish kerak.`,
        en: `The LC expired on ${c.expiry} — the dates must be extended by an amendment before presenting.`,
      }),
    );
  const upcoming = datedTasks(c).filter((t) => (t.days ?? 0) >= 0).slice(0, 3);
  const dates = upcoming.length ? upcoming.map((t) => taskLine(t, lang)) : lcDateLines(c, lang);
  if (dates.length) {
    out.push(L(lang, { ru: "**Ближайшие сроки:**", uz: "**Yaqin muddatlar:**", en: "**Next deadlines:**" }));
    out.push(dates.join("\n"));
  }
  if (missing.length)
    out.push(
      L(lang, {
        ru: "Счёт, упаковочный лист, заявку на сертификат, инструкцию для CMR и письмо в банк можно собрать в ИИ-конструкторе по данным отгрузки.",
        uz: "Hisob-faktura, qadoqlash varaqasi, sertifikat arizasi, CMR yo'riqnomasi va bankka xatni jo'natma ma'lumotlari bo'yicha SI-konstruktorda yig'ish mumkin.",
        en: "The invoice, packing list, certificate application, CMR instructions and bank cover letter can be assembled in the AI builder from the shipment data.",
      }),
    );
  return out;
}

function answerDeadline(c: ParsedChatContext, lang: Lang): string[] {
  const out: string[] = [];
  const todayIso = dmyToIso(c.today);
  const expiryIso = dmyToIso(c.expiry);
  const expiryDays = todayIso && expiryIso ? diffDays(todayIso, expiryIso) : null;
  const hard = datedTasks(c).filter((t) => t.hard);
  const overdue = hard.filter((t) => (t.days ?? 0) < 0);
  const upcoming = hard.filter((t) => (t.days ?? 0) >= 0);
  const todayLine = c.today ? L(lang, { ru: ` Сегодня ${c.today}.`, uz: ` Bugun ${c.today}.`, en: ` Today is ${c.today}.` }) : "";

  if (expiryDays !== null && expiryDays < 0) {
    out.push(
      L(lang, {
        ru: `**По датам уже поздно.** Аккредитив истёк ${c.expiry}.${todayLine}`,
        uz: `**Sanalar bo'yicha kech.** Akkreditiv muddati ${c.expiry} da tugagan.${todayLine}`,
        en: `**By the dates it is too late.** The LC expired on ${c.expiry}.${todayLine}`,
      }),
    );
    out.push(
      L(lang, {
        ru: "Подать документы можно только после продления срока — обсудите изменение аккредитива с покупателем и банком.",
        uz: "Hujjatlarni faqat muddat uzaytirilgandan keyin topshirish mumkin — akkreditivni o'zgartirishni xaridor va bank bilan muhokama qiling.",
        en: "Documents can only be presented after the dates are extended — discuss an LC amendment with the buyer and the bank.",
      }),
    );
  } else if (overdue.length) {
    out.push(
      L(lang, {
        ru: `**Один из сроков уже прошёл.**${todayLine}`,
        uz: `**Muddatlardan biri o'tib ketgan.**${todayLine}`,
        en: `**One of the deadlines has passed.**${todayLine}`,
      }),
    );
    out.push(overdue.map((t) => taskLine(t, lang)).join("\n"));
    out.push(L(lang, { ru: "Свяжитесь с банком до подачи документов.", uz: "Hujjatlarni topshirishdan oldin bank bilan bog'laning.", en: "Talk to the bank before presenting the documents." }));
  } else {
    const minDays = Math.min(...upcoming.map((t) => t.days ?? Infinity), expiryDays ?? Infinity);
    if (!Number.isFinite(minDays))
      out.push(L(lang, { ru: "**Точно сказать нельзя:** в аккредитиве не нашлось нужных дат.", uz: "**Aniq aytib bo'lmaydi:** akkreditivda kerakli sanalar topilmadi.", en: "**Can't say for sure:** the LC has no usable dates." }));
    else if (minDays <= 3)
      out.push(L(lang, { ru: `**Впритык — ближайший срок через ${minDays} дн.**${todayLine}`, uz: `**Juda yaqin — eng yaqin muddat ${minDays} kundan keyin.**${todayLine}`, en: `**It's tight — the nearest deadline is in ${minDays} days.**${todayLine}` }));
    else out.push(L(lang, { ru: `**Да, время есть.**${todayLine}`, uz: `**Ha, vaqt bor.**${todayLine}`, en: `**Yes, there is time.**${todayLine}` }));
    const lines = upcoming.length ? upcoming.map((t) => taskLine(t, lang)) : lcDateLines(c, lang);
    if (lines.length) out.push(lines.join("\n"));
  }
  if (c.basis) out.push(L(lang, { ru: `Срок подачи: ${c.basis}.`, uz: `Topshirish muddati: ${c.basis}.`, en: `Presentation deadline: ${c.basis}.` }));
  const missing = c.missing ?? [];
  if (missing.length)
    out.push(L(lang, { ru: `Ещё не хватает документов: ${missing.length} — начните с них.`, uz: `Yana ${missing.length} ta hujjat yetishmaydi — ulardan boshlang.`, en: `Still missing ${missing.length} documents — start with those.` }));
  const open = c.check ? c.check.discrepancy + c.check.needsReview : 0;
  if (open > 0) out.push(L(lang, { ru: `Открытых замечаний: ${open} — закройте их до подачи.`, uz: `Ochiq izohlar: ${open} — topshirishdan oldin yoping.`, en: `Open issues: ${open} — close them before presenting.` }));
  return out;
}

function answerFindings(c: ParsedChatContext, lang: Lang): string[] {
  const out: string[] = [];
  if (!c.check) {
    out.push(
      L(lang, {
        ru: "Сверки ещё не было. Загрузите документы и запустите сверку — тогда объясню, что не совпадает.",
        uz: "Hali tekshiruv bo'lmagan. Hujjatlarni yuklang va tekshiruvni boshlang — keyin nima mos kelmasligini tushuntiraman.",
        en: "There has been no check yet. Upload the documents and run the check — then I'll explain what doesn't match.",
      }),
    );
    return out;
  }
  if (!c.findings.length) {
    out.push(L(lang, { ru: "**Открытых расхождений нет.**", uz: "**Ochiq nomuvofiqliklar yo'q.**", en: "**No open discrepancies.**" }));
    if (c.finalLine) out.push(c.finalLine);
  } else {
    out.push(
      L(lang, {
        ru: `**Открытых замечаний: ${c.findings.length}** (расхождений — ${c.check.discrepancy}, нужна проверка — ${c.check.needsReview}).`,
        uz: `**Ochiq izohlar: ${c.findings.length}** (nomuvofiqlik — ${c.check.discrepancy}, tekshirish kerak — ${c.check.needsReview}).`,
        en: `**Open issues: ${c.findings.length}** (discrepancies — ${c.check.discrepancy}, needs review — ${c.check.needsReview}).`,
      }),
    );
    const status = (s: CtxFinding["status"]) =>
      s === "discrepancy"
        ? L(lang, { ru: "расхождение", uz: "nomuvofiqlik", en: "discrepancy" })
        : L(lang, { ru: "нужна проверка", uz: "tekshirish kerak", en: "needs review" });
    const rule = L(lang, { ru: "правило", uz: "qoida", en: "rule" });
    const todo = L(lang, { ru: "Что сделать:", uz: "Nima qilish kerak:", en: "What to do:" });
    out.push(
      c.findings
        .slice(0, 6)
        .map((f, i) => `${i + 1}. **${f.title}** (${rule} ${f.rule}, ${status(f.status)}). ${f.message}${f.action ? ` **${todo}** ${f.action}` : ""}`)
        .join("\n"),
    );
    out.push(
      L(lang, {
        ru: "Число в документе не меняем под аккредитив: исправленный документ выпускается новой версией.",
        uz: "Hujjatdagi raqamni akkreditivga moslab o'zgartirmaymiz: tuzatilgan hujjat yangi versiya sifatida chiqariladi.",
        en: "Never change a number to match the LC: a corrected document is issued as a new version.",
      }),
    );
  }
  if (c.check.stale)
    out.push(L(lang, { ru: "Данные менялись после этой сверки — запустите её заново.", uz: "Bu tekshiruvdan keyin ma'lumotlar o'zgargan — uni qayta ishga tushiring.", en: "The data changed after this check — run it again." }));
  return out;
}

function answerSummary(c: ParsedChatContext, lang: Lang): string[] {
  const out: string[] = [];
  if (c.title) out.push(`**${c.title}**`);
  const facts: string[] = [];
  if (c.amount !== null) facts.push(`${fmtNum(c.amount, lang)} ${c.currency ?? ""}`.trim());
  if (c.latestShipment) facts.push(L(lang, { ru: `отгрузка до ${c.latestShipment}`, uz: `jo'natish ${c.latestShipment} gacha`, en: `ship by ${c.latestShipment}` }));
  if (c.expiry) facts.push(L(lang, { ru: `действует до ${c.expiry}`, uz: `${c.expiry} gacha amal qiladi`, en: `valid until ${c.expiry}` }));
  if (facts.length) out.push(`${L(lang, { ru: "Аккредитив", uz: "Akkreditiv", en: "LC" })} ${c.lcNumber ?? ""}: ${facts.join(", ")}.`.replace("  ", " "));
  const missing = c.missing ?? [];
  out.push(
    L(lang, {
      ru: `Документы: загружено ${c.uploaded.length}, не хватает ${missing.length}.`,
      uz: `Hujjatlar: ${c.uploaded.length} ta yuklangan, ${missing.length} ta yetishmaydi.`,
      en: `Documents: ${c.uploaded.length} uploaded, ${missing.length} missing.`,
    }),
  );
  out.push(
    c.check
      ? L(lang, {
          ru: `Сверка: расхождений — ${c.check.discrepancy}, нужна проверка — ${c.check.needsReview}.`,
          uz: `Tekshiruv: nomuvofiqlik — ${c.check.discrepancy}, tekshirish kerak — ${c.check.needsReview}.`,
          en: `Check: ${c.check.discrepancy} discrepancies, ${c.check.needsReview} need review.`,
        })
      : L(lang, { ru: "Сверки ещё не было.", uz: "Hali tekshiruv bo'lmagan.", en: "No check yet." }),
  );
  const next = datedTasks(c).find((t) => (t.days ?? 0) >= 0);
  if (next) out.push(L(lang, { ru: "Ближайший срок:", uz: "Eng yaqin muddat:", en: "Next deadline:" }) + ` ${next.date} — ${next.title} (${inDays(next.days ?? 0, lang)}).`);
  out.push(
    L(lang, {
      ru: "Без ИИ я отвечаю на три вопроса: что ещё подготовить, успеваем ли по срокам и что значат расхождения. Чтобы отвечать на любые вопросы, подключите ключ Claude API.",
      uz: "SI siz uchta savolga javob beraman: yana nima tayyorlash kerak, muddatga ulguramizmi va nomuvofiqliklar nimani anglatadi. Har qanday savolga javob olish uchun Claude API kalitini ulang.",
      en: "Without AI I answer three questions: what else to prepare, whether we are in time and what the discrepancies mean. Connect a Claude API key to ask anything.",
    }),
  );
  return out;
}

const DEMO_NOTE: Record<Lang, string> = {
  ru: "Демо-режим: ответ собран из данных сделки, без ИИ.",
  uz: "Demo rejim: javob SI siz, bitim ma'lumotlaridan tuzildi.",
  en: "Demo mode: this answer is built from the deal data, without AI.",
};

/** Old-style answer for contexts that don't follow the server format: the lines that match the question. */
function legacyAnswer(context: string, question: string, lang: Lang): string {
  const lines = context.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const words = Array.from(new Set(question.toLowerCase().match(/[\p{L}\d-]{4,}/gu) ?? []));
  const byQuestion = lines.filter((l) => words.some((w) => l.toLowerCase().includes(w)));
  const keyLines = lines.filter((l) => KEY_LINE.test(l));
  const picked: string[] = [];
  for (const l of [...byQuestion, ...keyLines]) {
    if (!picked.includes(l)) picked.push(l);
    if (picked.length >= 8) break;
  }
  if (!picked.length) picked.push(...lines.slice(0, 6));
  const body = picked.length
    ? picked.map((l) => `• ${l.replace(/^[-•*]\s*/, "")}`).join("\n")
    : L(lang, { ru: "По сделке пока нет данных — загрузите аккредитив.", uz: "Bitim bo'yicha hali ma'lumot yo'q — akkreditivni yuklang.", en: "No deal data yet — upload the letter of credit." });
  const intro = L(lang, { ru: "Вот что есть в данных сделки по вашему вопросу:", uz: "Savolingiz bo'yicha bitim ma'lumotlarida quyidagilar bor:", en: "Here is what the deal data says about your question:" });
  return `${intro}\n\n${body}\n\n${DEMO_NOTE[lang]} ${BANK[lang]}`;
}

const KEY_LINE = /расхожд|discrep|nomuvofiq|нужна провер|needs.?review|tekshir|срок|deadline|muddat|осталось|days? left|qoldi|отгруз|shipment|jo'nat|подач|present|taqdim|истеч|expir|amal qilish|задач|task|vazifa|не хватает|missing|yetishma/i;

/** Deterministic answer for demo mode, derived only from the provided context. Exported for tests. */
export function mockAnswer(context: string, messages: ChatMessage[], lang: Lang): string {
  const question = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const c = parseChatContext(context);
  if (!c.structured) return legacyAnswer(context, question, lang);
  const intent = chatIntent(question);
  const body = c.lcMissing && intent !== "summary" ? [NO_LC[lang]] : intent === "prepare" ? answerPrepare(c, lang) : intent === "deadline" ? answerDeadline(c, lang) : intent === "findings" ? answerFindings(c, lang) : c.lcMissing ? [NO_LC[lang], ...answerSummary(c, lang).slice(-1)] : answerSummary(c, lang);
  return `${body.join("\n\n")}\n\n${DEMO_NOTE[lang]} ${BANK[lang]}`;
}

export function chatStream(opts: { context: string; messages: ChatMessage[]; lang: Lang }): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const lang = opts.lang;

  if (!aiEnabled()) {
    const text = mockAnswer(opts.context, opts.messages, lang);
    const chunks = text.match(/[\s\S]{1,48}/g) ?? [text];
    let i = 0;
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (i >= chunks.length) {
          controller.close();
          return;
        }
        controller.enqueue(enc.encode(chunks[i++]));
        await new Promise((r) => setTimeout(r, 8));
      },
    });
  }

  const messages = normalizeMessages(opts.messages);
  let abort: (() => void) | null = null;
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      if (!messages.length) {
        controller.enqueue(enc.encode(L(lang, { ru: "Задайте вопрос по сделке.", uz: "Bitim bo'yicha savol bering.", en: "Ask a question about the deal." })));
        controller.close();
        return;
      }
      try {
        const stream = getClient().beta.messages.stream({
          model: modelName(),
          max_tokens: 8000,
          betas: [FALLBACK_BETA],
          fallbacks: "default",
          system: systemPrompt(opts.context, lang),
          messages,
          output_config: { effort: "medium" },
        });
        abort = () => stream.abort();
        let wrote = false;
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            controller.enqueue(enc.encode(event.delta.text));
            wrote = true;
          }
        }
        const final = await stream.finalMessage();
        if (final.stop_reason === "refusal") controller.enqueue(enc.encode(REFUSAL[lang]));
        else if (!wrote) controller.enqueue(enc.encode(APOLOGY[lang].trim()));
      } catch (e) {
        const status = e instanceof Anthropic.APIError ? e.status : undefined;
        if (!(e instanceof Anthropic.APIUserAbortError)) {
          console.warn(`[aniq/ai] chat stream failed${status ? ` (${status})` : ""}`);
          try {
            controller.enqueue(enc.encode(APOLOGY[lang]));
          } catch {
            /* stream already closed */
          }
        }
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      abort?.();
    },
  });
}
