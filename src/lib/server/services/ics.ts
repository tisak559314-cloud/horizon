import { addDays, isValidIso } from "@/lib/engine/dates";
import type { Deal, Lang, RoadmapTask } from "@/lib/types";

/** RFC 5545 text escaping. */
function esc(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Folds a content line at 75 octets (UTF-8 safe), continuation lines start with a space. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
      limit = 74; // continuation lines carry a leading space
    }
    cur += ch;
    curBytes += b;
  }
  if (cur) out.push(cur);
  return out.join("\r\n ");
}

const ymd = (iso: string) => iso.replace(/-/g, "");

/**
 * Domain part of event UIDs (RFC 5545: globally unique, stable). Never the request host: behind a proxy that is the
 * bind address (0.0.0.0), and a UID must not change with how the file was fetched. ANIQ_PUBLIC_HOST overrides.
 */
export const DEFAULT_UID_HOST = "aniq.uz";

export function icsUidHost(env: Record<string, string | undefined> = process.env): string {
  const h = (env.ANIQ_PUBLIC_HOST ?? "").trim().toLowerCase().replace(/:\d+$/, "");
  const isIp = /^[\d.]+$/.test(h) || h.includes(":");
  if (!h || isIp || h === "localhost" || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) return DEFAULT_UID_HOST;
  return h;
}

function stamp(d = new Date()): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

const ALARMS: Array<{ trigger: string; days: number }> = [
  { trigger: "-P10D", days: 10 },
  { trigger: "-P3D", days: 3 },
  { trigger: "-P1D", days: 1 },
];

export function buildIcs(deal: Deal, tasks: RoadmapTask[], lang: Lang, host: string = icsUidHost()): string {
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Aniq//LC Roadmap//RU",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`Aniq · ${deal.title}`)}`,
    "X-WR-TIMEZONE:Asia/Tashkent",
  ];
  const dtstamp = stamp();
  const left = (n: number) => (lang === "ru" ? `Через ${n} дн.` : lang === "uz" ? `${n} kundan keyin` : `In ${n} days`);
  for (const t of tasks) {
    if (!isValidIso(t.dueDate)) continue; // an impossible stored date is left out, never thrown on
    const summary = `${t.hard ? "⚠ " : ""}${t.title} — ${deal.title}`;
    const desc = [t.description, t.dateBasis].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${t.id}@${host}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${ymd(t.dueDate)}`,
      `DTEND;VALUE=DATE:${ymd(addDays(t.dueDate, 1))}`,
      `SUMMARY:${esc(summary)}`,
    );
    if (desc) lines.push(`DESCRIPTION:${esc(desc)}`);
    lines.push(`CATEGORIES:${t.hard ? "DEADLINE" : "TASK"}`, `STATUS:${t.status === "done" ? "CONFIRMED" : "TENTATIVE"}`, "TRANSP:TRANSPARENT");
    for (const a of ALARMS) {
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(`${left(a.days)}: ${t.title}`)}`, `TRIGGER:${a.trigger}`, "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
