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

function nextDay(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function stamp(d = new Date()): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

const ALARMS: Array<{ trigger: string; days: number }> = [
  { trigger: "-P10D", days: 10 },
  { trigger: "-P3D", days: 3 },
  { trigger: "-P1D", days: 1 },
];

export function buildIcs(deal: Deal, tasks: RoadmapTask[], lang: Lang, host = "aniq.local"): string {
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
    if (!t.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(t.dueDate)) continue;
    const summary = `${t.hard ? "⚠ " : ""}${t.title} — ${deal.title}`;
    const desc = [t.description, t.dateBasis].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${t.id}@${host}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${ymd(t.dueDate)}`,
      `DTEND;VALUE=DATE:${ymd(nextDay(t.dueDate))}`,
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
