/**
 * Renders the markdown-light AST (paragraphs, lists, bold) as React elements — no HTML injection.
 * «**Что сделать:** …» inside a paragraph or a list item becomes its own lime action box (like a finding card),
 * and digit groups ("99 000") never break across lines.
 */
import { Fragment } from "react";
import { Icon } from "@/components/ui/Icon";
import { parseMarkdownLight, splitAction, type Inline } from "./markdown";

/**
 * Numbers never break across lines: "99 000" keeps its digit groups together, and a number stays with its unit or
 * currency ("1 000 CTN", "500 000 USD", "149 дн.", "USD 500 000", "№ 4").
 */
const UNIT = "(?:USD|EUR|UZS|RUB|GBP|CNY|PCS|CTN|KGS|kg|кг|т|шт\\.?|дн\\.?|дней|дня|день|kun|days?|сум|so['ʻ’]m|%)";
const RE_GROUP = /(\d) (?=\d{3}(?!\d))/g;
const RE_UNIT_AFTER = new RegExp("(\\d) (?=" + UNIT + "(?!\\p{L}))", "gu");
const RE_UNIT_BEFORE = /(\b(?:USD|EUR|UZS)|№) (?=\d)/g;
export const keepNumbers = (s: string) => s.replace(RE_GROUP, "$1 ").replace(RE_UNIT_AFTER, "$1 ").replace(RE_UNIT_BEFORE, "$1 ");

/** "17.05.2027 — Срок репатриации…" → the date as a tabular label in front of the item. */
const DATE_LEAD = /^(\d{2}\.\d{2}\.\d{4})\s+[—–-]\s+/;

function Inlines({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) => (p.bold ? <strong key={i}>{keepNumbers(p.text)}</strong> : <Fragment key={i}>{keepNumbers(p.text)}</Fragment>))}
    </>
  );
}

function ActionBox({ label, parts }: { label: string; parts: Inline[] }) {
  return (
    <span className="mt-2 flex gap-2.5 rounded-[14px] border-[1.5px] border-ink bg-lime px-3 py-2.5">
      <span className="mt-px grid h-6 w-6 flex-none place-items-center rounded-full bg-ink text-lime" aria-hidden="true">
        <Icon name="arrow-right" size={13} />
      </span>
      <span className="min-w-0 leading-snug">
        <strong>{label}</strong> <Inlines parts={parts} />
      </span>
    </span>
  );
}

/** A list item: a leading date becomes a small tabular label, the rest is rich text. */
function Item({ parts }: { parts: Inline[] }) {
  const first = parts[0];
  const m = first && !first.bold ? DATE_LEAD.exec(first.text) : null;
  if (!m) return <Rich parts={parts} />;
  const rest = [{ ...first, text: first.text.slice(m[0].length) }, ...parts.slice(1)].filter((p) => p.text);
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className="rounded-pill bg-white px-2 py-0.5 text-sm font-semibold tabular-nums ring-1 ring-line">{m[1]}</span>
      <span className="min-w-0">
        <Rich parts={rest} />
      </span>
    </span>
  );
}

/** An item / line, with the action part split off into a box. */
function Rich({ parts }: { parts: Inline[] }) {
  const sp = splitAction(parts);
  if (!sp) return <Inlines parts={parts} />;
  return (
    <>
      {sp.before.length ? <Inlines parts={sp.before} /> : null}
      <ActionBox label={sp.label} parts={sp.after} />
    </>
  );
}

export function ChatMarkdown({ text }: { text: string }) {
  const blocks = parseMarkdownLight(text);
  return (
    <div className="grid gap-2.5 break-words">
      {blocks.map((b, i) => {
        if (b.kind === "h") {
          return (
            <p key={i} className="m-0 font-bold">
              <Inlines parts={b.inline} />
            </p>
          );
        }
        if (b.kind === "ul") {
          return (
            <ul key={i} className="m-0 grid list-disc gap-1.5 pl-5 marker:text-ink-3">
              {b.items.map((it, j) => (
                <li key={j}>
                  <Item parts={it} />
                </li>
              ))}
            </ul>
          );
        }
        if (b.kind === "ol") {
          return (
            <ol key={i} start={b.start} className="m-0 grid list-decimal gap-2.5 pl-5 marker:font-semibold">
              {b.items.map((it, j) => (
                <li key={j}>
                  <Rich parts={it} />
                </li>
              ))}
            </ol>
          );
        }
        if (b.kind === "calc") {
          return (
            <p key={i} className="m-0 grid gap-1 rounded-[14px] bg-white px-3 py-2.5 ring-1 ring-line sm:grid-cols-[auto_minmax(0,1fr)] sm:items-baseline sm:gap-3">
              <span className="text-sm font-semibold text-ink-3">{b.label}</span>
              <span className="font-semibold tabular-nums [overflow-wrap:anywhere]">{keepNumbers(b.expr)}</span>
            </p>
          );
        }
        if (b.kind === "note") {
          return (
            <p key={i} className="m-0 border-t border-line pt-2.5 text-sm text-ink-3">
              {keepNumbers(b.text)}
            </p>
          );
        }
        return (
          <p key={i} className="m-0">
            {b.lines.map((ln, j) => (
              <Fragment key={j}>
                {j > 0 ? <br /> : null}
                <Rich parts={ln} />
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
