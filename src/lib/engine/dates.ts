/**
 * Date math on "YYYY-MM-DD" strings, always in UTC (no timezone drift).
 * Pure functions — safe in browser and Node.
 */
import type { Lang } from "../types";

const DAY_MS = 86_400_000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse "YYYY-MM-DD" into a UTC timestamp (ms). Throws on malformed input. */
export function isoToUtcMs(iso: string): number {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`Invalid ISO date: ${iso}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    throw new Error(`Invalid calendar date: ${iso}`);
  }
  return ms;
}

export function isValidIso(iso: string | null | undefined): iso is string {
  if (!iso || !ISO_RE.test(iso)) return false;
  try {
    isoToUtcMs(iso);
    return true;
  } catch {
    return false;
  }
}

/** Earliest / latest year a user-entered business date may have (LCs, tasks, shipments). */
export const MIN_DATE_YEAR = 2000;
export const MAX_DATE_YEAR = 2100;

/**
 * A real calendar date in a sane range: isValidIso + year within MIN_DATE_YEAR…MAX_DATE_YEAR.
 * isPlausibleIso("2026-02-28") === true; "2026-02-31", "9999-12-31", "0000-00-00" → false.
 */
export function isPlausibleIso(iso: string | null | undefined): iso is string {
  if (!isValidIso(iso)) return false;
  const y = Number(iso.slice(0, 4));
  return y >= MIN_DATE_YEAR && y <= MAX_DATE_YEAR;
}

export function utcMsToIso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  return utcMsToIso(isoToUtcMs(iso) + n * DAY_MS);
}

/** b − a in whole days. diffDays("2026-11-18", "2026-11-28") === 10. */
export function diffDays(a: string, b: string): number {
  return Math.round((isoToUtcMs(b) - isoToUtcMs(a)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(iso: string): number {
  return new Date(isoToUtcMs(iso)).getUTCDay();
}

export function isWeekend(iso: string): boolean {
  const d = weekday(iso);
  return d === 0 || d === 6;
}

/**
 * Fixed-date public holidays of Uzbekistan (MM-DD). Moving holidays (Ramazon / Qurbon hayit)
 * depend on the lunar calendar and are announced yearly — check the bank calendar for them.
 */
export const UZ_FIXED_HOLIDAYS: ReadonlyArray<{ mmdd: string; name: Record<Lang, string> }> = [
  { mmdd: "01-01", name: { ru: "Новый год", uz: "Yangi yil", en: "New Year" } },
  { mmdd: "03-08", name: { ru: "Международный женский день", uz: "Xalqaro xotin-qizlar kuni", en: "International Women's Day" } },
  { mmdd: "03-21", name: { ru: "Навруз", uz: "Navro'z", en: "Navruz" } },
  { mmdd: "05-09", name: { ru: "День памяти и почестей", uz: "Xotira va qadrlash kuni", en: "Day of Remembrance and Honour" } },
  { mmdd: "09-01", name: { ru: "День независимости", uz: "Mustaqillik kuni", en: "Independence Day" } },
  { mmdd: "10-01", name: { ru: "День учителя и наставника", uz: "O'qituvchi va murabbiylar kuni", en: "Teachers' Day" } },
  { mmdd: "12-08", name: { ru: "День Конституции", uz: "Konstitutsiya kuni", en: "Constitution Day" } },
];

export function isUzHoliday(iso: string): boolean {
  isoToUtcMs(iso); // validate
  const mmdd = iso.slice(5);
  return UZ_FIXED_HOLIDAYS.some((h) => h.mmdd === mmdd);
}

export function uzHolidayName(iso: string, lang: Lang): string | null {
  const mmdd = iso.slice(5);
  const h = UZ_FIXED_HOLIDAYS.find((x) => x.mmdd === mmdd);
  return h ? h.name[lang] : null;
}

export function isWorkingDay(iso: string): boolean {
  return !isWeekend(iso) && !isUzHoliday(iso);
}

/**
 * The latest working day on or before `iso` (Mon–Fri, not a fixed UZ holiday).
 * previousWorkingDay("2026-11-28") (Saturday) === "2026-11-27"; a working day returns itself.
 */
export function previousWorkingDay(iso: string): string {
  let d = iso;
  for (let i = 0; i < 30 && !isWorkingDay(d); i++) d = addDays(d, -1);
  return d;
}

/** The earliest working day on or after `iso`. */
export function nextWorkingDay(iso: string): string {
  let d = iso;
  for (let i = 0; i < 30 && !isWorkingDay(d); i++) d = addDays(d, 1);
  return d;
}

/** Add n working days (n ≥ 0): addWorkingDays(fri, 1) === next monday. */
export function addWorkingDays(iso: string, n: number): string {
  let d = iso;
  let left = n;
  while (left > 0) {
    d = addDays(d, 1);
    if (isWorkingDay(d)) left--;
  }
  return d;
}

/** Today's date in Asia/Tashkent (UTC+5, no DST). */
export function todayInTashkent(now: Date = new Date()): string {
  return utcMsToIso(now.getTime() + 5 * 3_600_000);
}

const WEEKDAYS: Record<Lang, string[]> = {
  ru: ["воскресенье", "понедельник", "вторник", "среда", "четверг", "пятница", "суббота"],
  uz: ["yakshanba", "dushanba", "seshanba", "chorshanba", "payshanba", "juma", "shanba"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
};

const WEEKDAYS_SHORT: Record<Lang, string[]> = {
  ru: ["вс", "пн", "вт", "ср", "чт", "пт", "сб"],
  uz: ["yak", "du", "se", "chor", "pay", "ju", "sha"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

export function weekdayName(iso: string, lang: Lang): string {
  return WEEKDAYS[lang][weekday(iso)];
}

export function weekdayShort(iso: string, lang: Lang): string {
  return WEEKDAYS_SHORT[lang][weekday(iso)];
}

/** "28.11.2026" */
export function formatDate(iso: string | null | undefined, _lang: Lang = "ru"): string {
  if (!iso || !isValidIso(iso)) return "—";
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

/** "28.11" */
export function formatDayMonth(iso: string | null | undefined): string {
  if (!iso || !isValidIso(iso)) return "—";
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
}

export function minIso(...dates: Array<string | null | undefined>): string | null {
  const v = dates.filter((d): d is string => isValidIso(d));
  if (!v.length) return null;
  return v.reduce((a, b) => (a <= b ? a : b));
}

export function maxIso(...dates: Array<string | null | undefined>): string | null {
  const v = dates.filter((d): d is string => isValidIso(d));
  if (!v.length) return null;
  return v.reduce((a, b) => (a >= b ? a : b));
}
