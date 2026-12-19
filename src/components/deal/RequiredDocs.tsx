"use client";
import Link from "next/link";
import { useState } from "react";
import { useT } from "@/lib/i18n";
import type { DocType } from "@/lib/types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DocTypeIcon } from "@/components/ui/DocTypeIcon";
import { Icon } from "@/components/ui/Icon";
import { builderHref, type RequiredCoverageItem } from "./helpers";

/**
 * Checklist of documents the LC requires: present ✓ (link to the document) or missing → upload.
 * `quiet` (the overview): «Загрузить» is a small text link — the outlined buttons live on «Документы».
 */
export function RequiredDocs({
  dealId,
  items,
  onUpload,
  quiet,
}: {
  dealId: string;
  items: RequiredCoverageItem[];
  onUpload: (docType: DocType) => void;
  quiet?: boolean;
}) {
  const t = useT();
  const present = items.filter((i) => i.document).length;
  const [quoteOpen, setQuoteOpen] = useState<Set<string>>(() => new Set());
  const toggleQuote = (id: string) =>
    setQuoteOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return (
    <Card as="section" aria-labelledby="req-h">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="req-h" className="h3">
          {t("deal.required.title")}
        </h2>
        {items.length > 0 && (
          <Badge tone={present === items.length ? "ok" : "warn"}>
            {t("common.of", { a: present, b: items.length })}
          </Badge>
        )}
      </div>
      {items.length === 0 ? (
        <p className="m-0 text-ink-3">{t("deal.required.none")}</p>
      ) : (
        <ul className="m-0 grid p-0" style={{ listStyle: "none" }}>
          {items.map((it) => {
            const build = builderHref(dealId, it.docType);
            const name = t(`doctype.${it.docType}`);
            return (
              <li
                key={it.id}
                className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 border-b border-line py-3.5 first:pt-1 last:border-b-0 last:pb-0"
              >
                <DocTypeIcon docType={it.docType} boxed size={18} />
                <div className="grid min-w-0 gap-1.5">
                  {/* wide: the status on the title line; phones: the pill goes under the title, so neither the
                      title nor the document number ever breaks inside a word */}
                  <div className="flex flex-col items-start gap-1.5 sm:flex-row sm:justify-between sm:gap-x-3">
                    <span className="min-w-0 max-w-full pt-1 font-display text-[0.92rem] leading-tight font-bold tracking-[-0.01em] hyphens-manual [overflow-wrap:normal] sm:flex-1">
                      {name}
                    </span>
                    {it.document ? (
                      <Link
                        href={`/deals/${encodeURIComponent(dealId)}/documents/${encodeURIComponent(it.document.id)}`}
                        className="pill pill-ok min-h-10 max-w-full flex-none whitespace-nowrap hover:underline sm:min-h-8 sm:max-w-[60%]"
                        aria-label={`${t("deal.required.present")}: ${it.document.label}`}
                        title={it.document.label}
                      >
                        <Icon name="check" size={14} className="flex-none" />
                        <span className="min-w-0 truncate">{it.document.label}</span>
                      </Link>
                    ) : (
                      <span className="pill pill-na flex-none max-sm:hidden">{t("deal.required.noFile")}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {it.originals != null ? (
                      <Badge>{t("deal.required.originals", { n: it.originals })}</Badge>
                    ) : null}
                    {it.copies != null ? (
                      <Badge>{t("deal.required.copies", { n: it.copies })}</Badge>
                    ) : null}
                    {it.description ? (
                      <button
                        type="button"
                        className="-my-1 inline-flex min-h-10 items-center gap-1 rounded-pill px-1.5 text-[0.8rem] font-semibold text-ink-3 hover:text-ink sm:min-h-8"
                        aria-expanded={quoteOpen.has(it.id)}
                        onClick={() => toggleQuote(it.id)}
                      >
                        <Icon
                          name="chevron-down"
                          size={14}
                          className={quoteOpen.has(it.id) ? "rotate-180 transition-transform" : "transition-transform"}
                        />
                        {t("deal.required.asInLc")}
                      </button>
                    ) : null}
                    {!it.document && quiet ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onUpload(it.docType)}
                          className="-my-1 inline-flex min-h-10 items-center gap-1 rounded-pill px-1.5 text-[0.85rem] font-semibold text-blue hover:underline sm:min-h-8"
                          aria-label={`${t("btn.upload")}: ${name}`}
                        >
                          <Icon name="upload" size={15} />
                          {t("btn.upload")}
                        </button>
                        {build ? (
                          <Link
                            href={build}
                            className="-my-1 inline-flex min-h-10 items-center gap-1 rounded-pill px-1.5 text-[0.85rem] font-semibold text-blue hover:underline sm:min-h-8"
                            aria-label={`${t("deal.docs.build")}: ${name}`}
                          >
                            <Icon name="sparkle" size={15} />
                            {t("deal.docs.buildShort")}
                          </Link>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                  {it.description && quoteOpen.has(it.id) ? (
                    <blockquote className="m-0 border-l-2 border-line pl-3 text-[0.85rem] leading-snug break-words text-ink-3">
                      {it.description}
                      {it.issuer ? (
                        <span className="mt-1 block">{t("deal.required.issuer", { issuer: it.issuer })}</span>
                      ) : null}
                    </blockquote>
                  ) : null}
                  {!it.document && !quiet ? (
                    <div className="flex flex-wrap items-center gap-x-0.5 gap-y-1">
                      <Button
                        size="s"
                        icon="upload"
                        onClick={() => onUpload(it.docType)}
                        aria-label={`${t("btn.upload")}: ${name}`}
                      >
                        {t("btn.upload")}
                      </Button>
                      {build ? (
                        <Link
                          href={build}
                          className="inline-flex min-h-10 items-center gap-1 rounded-pill px-2 text-[0.85rem] font-semibold text-blue hover:bg-bg-2"
                          aria-label={`${t("deal.docs.build")}: ${name}`}
                        >
                          <Icon name="sparkle" size={15} />
                          {t("deal.docs.buildShort")}
                        </Link>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
