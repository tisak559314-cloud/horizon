/**
 * Paper-like rendering of a builder draft (DraftDocument). The document itself is in English (trade documents are
 * issued in English under the LC), so column captions are fixed English words, like the server's printable HTML.
 * Used in the builder preview and on the printable page /deals/[id]/builder/[draftId].
 * Every figure — line items and totals — goes through one formatter (paperNum / paperValue): thin-space thousands,
 * dot decimals, cents only on money. Display only: stored values are never changed.
 */
import type { DraftDocument, DraftLine } from "@/lib/types";
import { cx } from "@/components/ui/utils";
import { paperNum, paperValue } from "./format";

type Col = { key: keyof DraftLine; label: string; num?: boolean; money?: boolean };

/** Columns that actually have values in at least one line (no empty columns on paper). */
export function draftColumns(d: Pick<DraftDocument, "docType" | "lines"> & { totals?: DraftDocument["totals"] }): Col[] {
  const cur = paperCurrency(d.totals ?? []);
  const cover = d.docType === "COVER_LETTER";
  const all: Col[] = cover
    ? [
        { key: "description", label: "Document" },
        { key: "quantity", label: "Originals", num: true },
        { key: "amount", label: "Copies", num: true },
      ]
    : [
        { key: "description", label: "Description of goods" },
        { key: "cartons", label: "Cartons", num: true },
        { key: "pcsPerCarton", label: "PCS / CTN", num: true },
        { key: "quantity", label: "Quantity", num: true },
        { key: "unit", label: "Unit" },
        { key: "unitPrice", label: cur ? `Unit price, ${cur}` : "Unit price", num: true, money: true },
        { key: "amount", label: cur ? `Amount, ${cur}` : "Amount", num: true, money: true },
        { key: "netWeightKg", label: "Net, kg", num: true },
        { key: "grossWeightKg", label: "Gross, kg", num: true },
      ];
  return all.filter((c) => c.key === "description" || d.lines.some((l) => l[c.key] !== null && l[c.key] !== undefined && l[c.key] !== ""));
}

/** Currency of the money columns, read from the totals ("USD 500 000.00") — the lines themselves carry none. */
function paperCurrency(totals: DraftDocument["totals"]): string | null {
  for (const x of totals) {
    const m = /\b(USD|EUR|GBP|UZS|RUB|CNY|CHF|JPY|KZT|TRY|AED)\b/.exec(x.value);
    if (m) return m[1];
  }
  return null;
}

function cell(l: DraftLine, c: Col): string {
  const v = l[c.key];
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "number") return paperNum(v, c.money);
  return String(v);
}

function fmtDocDate(iso: string | null): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/** Header blocks that read better across the full width of the form (long free text). */
const isWide = (h: { label: string; value: string }) => /description|goods|documents|marks|statement|condition|remark|instruction/i.test(h.label) || h.value.length > 90;

/** Which header boxes span both columns: long text, and a box that would otherwise sit alone next to an empty cell. */
function headerSpans(header: Array<{ label: string; value: string }>): boolean[] {
  const wide = header.map(isWide);
  const out = wide.slice();
  let col = 0;
  header.forEach((_, i) => {
    if (wide[i]) {
      col = 0;
      return;
    }
    const nextBreaks = i === header.length - 1 || wide[i + 1];
    if (col === 0 && nextBreaks) out[i] = true;
    else col = col === 0 ? 1 : 0;
  });
  return out;
}

const th = "border border-black bg-[#efefef] px-2.5 py-2 text-[12px] font-bold uppercase leading-tight tracking-[0.04em] align-bottom print:text-[8pt]";
const td = "border border-black px-2.5 py-2";
const blank = "________";

/**
 * Looks like a real trade document: exporter + title block, boxed header fields, bordered table with right-aligned
 * tabular numbers, totals block, declarations, signature line and a place for the stamp. Prints cleanly on A4.
 */
export function DraftPaper({ draft, className }: { draft: Pick<DraftDocument, "docType" | "title" | "number" | "date" | "header" | "lines" | "totals" | "statements" | "footer">; className?: string }) {
  const cols = draftColumns(draft);
  const date = fmtDocDate(draft.date);
  const seller = draft.header.find((h) => /seller|exporter|shipper|beneficiary|sender/i.test(h.label));
  const [sellerName, ...sellerAddress] = seller ? seller.value.split("\n") : [];
  const spans = headerSpans(draft.header);
  return (
    <article
      className={cx(
        "draft-paper mx-auto flex w-full max-w-[860px] flex-col rounded-[6px] border border-line bg-white px-5 py-7 text-[13px] leading-[1.45] text-black shadow-card [font-variant-numeric:tabular-nums] [print-color-adjust:exact] sm:px-12 sm:py-12",
        "print:max-w-none print:rounded-none print:border-0 print:p-0 print:text-[9.5pt] print:shadow-none",
        className,
      )}
      aria-label={draft.title}
    >
      <header className="grid gap-4 border-b-[3px] border-black pb-5 sm:grid-cols-[minmax(200px,1fr)_minmax(0,max-content)] sm:items-end sm:gap-8">
        <div className="min-w-0">
          {sellerName ? <p className="m-0 text-[15px] font-extrabold uppercase tracking-[0.04em]">{sellerName}</p> : null}
          {sellerAddress.length ? <p className="m-0 mt-1 whitespace-pre-line text-[12px] text-black/65">{sellerAddress.join("\n")}</p> : null}
        </div>
        <div className="min-w-0 sm:text-right">
          <h2 className="m-0 text-balance font-sans text-[20px] font-extrabold uppercase leading-[1.15] tracking-[0.08em] sm:text-[24px]">{draft.title}</h2>
          <p className="m-0 mt-1.5 font-semibold">
            No. <span className={cx(!draft.number && "text-black/40")}>{draft.number || blank}</span>
            <span className="text-black/55"> dated </span>
            <span className={cx(!date && "text-black/40")}>{date ?? blank}</span>
          </p>
        </div>
      </header>

      {draft.header.length ? (
        <dl className="m-0 mt-6 grid border-l border-t border-black sm:grid-cols-2">
          {draft.header.map((h, i) => (
            <div key={i} className={cx("min-w-0 break-inside-avoid border-b border-r border-black px-3 py-2.5", spans[i] && "sm:col-span-2")}>
              <dt className="text-[12px] font-bold uppercase tracking-[0.05em] text-black/55 print:text-[8pt]">{h.label}</dt>
              <dd className="m-0 mt-0.5 whitespace-pre-line break-words font-semibold">{h.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {/* phones: one card per line, label left / value right — the table would need a sideways scroll */}
      {draft.lines.length ? (
        <ol className="m-0 mt-6 grid list-none gap-3 p-0 sm:hidden print:hidden">
          {draft.lines.map((l, i) => (
            <li key={i} className="border border-black">
              <p className="m-0 flex gap-2 border-b border-black bg-[#efefef] px-3 py-2 font-bold">
                <span>{i + 1}.</span>
                <span className="min-w-0 whitespace-pre-line break-words">{l.description}</span>
              </p>
              <dl className="m-0 grid px-3 py-1">
                {cols
                  .filter((c) => c.key !== "description" && cell(l, c))
                  .map((c) => (
                    <div key={c.key} className="flex items-baseline justify-between gap-4 border-b border-black/12 py-1.5 last:border-b-0">
                      <dt className="text-[12px] font-bold uppercase tracking-[0.04em] text-black/55">{c.label}</dt>
                      <dd className="m-0 whitespace-nowrap text-right font-semibold">{cell(l, c)}</dd>
                    </div>
                  ))}
              </dl>
            </li>
          ))}
        </ol>
      ) : null}

      {draft.lines.length ? (
        <div className="mt-6 hidden overflow-x-auto p-px sm:block print:block print:overflow-visible">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr>
                <th scope="col" className={cx(th, "w-8 text-right")}>
                  #
                </th>
                {cols.map((c) => (
                  <th key={c.key} scope="col" className={cx(th, c.key !== "description" && "w-px whitespace-nowrap", c.num && "text-right")}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {draft.lines.map((l, i) => (
                <tr key={i} className="break-inside-avoid align-top">
                  <td className={cx(td, "text-right text-black/60")}>{i + 1}</td>
                  {cols.map((c) => (
                    <td key={c.key} className={cx(td, c.key === "description" ? "min-w-[12em] whitespace-pre-line font-semibold" : "whitespace-nowrap", c.num && "text-right")}>
                      {cell(l, c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {draft.totals.length ? (
        <table className="ml-auto mt-4 w-full max-w-[400px] break-inside-avoid border-collapse">
          <tbody>
            {draft.totals.map((x, i) => (
              <tr key={i}>
                <th scope="row" className={cx(td, "bg-[#efefef] text-left text-[12px] font-bold uppercase tracking-[0.04em] print:text-[8pt]")}>
                  {x.label}
                </th>
                <td className={cx(td, "whitespace-nowrap text-right font-bold")}>{paperValue(x.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      {draft.statements.length ? (
        <div className="mt-7 grid break-inside-avoid gap-1.5 border-l-[3px] border-black pl-3">
          {draft.statements.map((s, i) => (
            <p key={i} className="m-0 font-semibold uppercase">
              {s}
            </p>
          ))}
        </div>
      ) : null}

      <footer className="mt-auto grid break-inside-avoid items-end gap-6 pt-12 sm:grid-cols-[minmax(0,1fr)_140px]">
        <div className="min-w-0">
          {draft.footer ? <p className="m-0 whitespace-pre-line">{draft.footer}</p> : null}
          {!draft.footer || !/signature/i.test(draft.footer) ? (
            <div className="mt-10 max-w-[300px] border-t border-black pt-1 text-[12px] uppercase tracking-[0.05em] text-black/55">Authorized signature</div>
          ) : null}
        </div>
        <div className="grid h-[120px] w-[120px] place-items-center rounded-full border-2 border-dashed border-black/25 text-center text-[12px] font-semibold uppercase tracking-[0.1em] text-black/35 sm:justify-self-end print:h-[30mm] print:w-[30mm]" aria-hidden="true">
          Stamp
        </div>
      </footer>
    </article>
  );
}
