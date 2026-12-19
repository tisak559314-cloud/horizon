"use client";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { fieldName } from "@/lib/engine/messages";
import { fmtDate, useI18n } from "@/lib/i18n";
import type { AmendmentStatus, LcAmendment } from "@/lib/types";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { formatValue } from "./helpers";
import { errText } from "./useDeal";

const TONE: Record<AmendmentStatus, BadgeTone> = {
  pending: "warn",
  accepted: "ok",
  rejected: "neutral",
};

/** LC amendments with status chips and accept / reject (only accepted ones change the terms). */
export function Amendments({
  amendments,
  onChanged,
}: {
  amendments: LcAmendment[];
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const yesNo = { yes: t("common.yes"), no: t("common.no") };

  const setStatus = async (a: LcAmendment, status: AmendmentStatus) => {
    setBusy(a.id + status);
    try {
      await api(`/api/amendments/${encodeURIComponent(a.id)}`, {
        method: "PATCH",
        body: { status },
      });
      toast.success(
        status === "accepted"
          ? t("deal.amend.acceptedToast")
          : t("deal.amend.rejectedToast"),
      );
      onChanged();
    } catch (e) {
      toast.error(t("common.error"), errText(e, ""));
    } finally {
      setBusy(null);
    }
  };

  if (amendments.length === 0) return null;
  const sorted = [...amendments].sort((a, b) => b.number - a.number);

  return (
    <Card as="section" aria-labelledby="amend-h">
      <h2 id="amend-h" className="h3 mb-2">
        {t("deal.amend.title")}
      </h2>
      <p className="mt-0 mb-4 text-sm text-ink-3">{t("deal.amend.note")}</p>
      <ul className="m-0 grid gap-3 p-0" style={{ listStyle: "none" }}>
        {sorted.map((a) => {
          const changes = Object.entries(a.changes ?? {}).filter(
            ([, v]) => v !== undefined,
          );
          return (
            <li key={a.id} className="rounded-card border border-line p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display font-bold">
                  {t("deal.amend.number", { n: a.number })}
                </span>
                {a.date ? (
                  <span className="text-sm text-ink-3">{fmtDate(a.date)}</span>
                ) : null}
                <Badge tone={TONE[a.status]}>
                  {t(`deal.amend.status.${a.status}`)}
                </Badge>
              </div>
              {changes.length > 0 && (
                <ul
                  className="mt-3 mb-0 grid gap-1 pl-0 text-sm"
                  style={{ listStyle: "none" }}
                >
                  {changes.map(([k, v]) => (
                    <li key={k} className="flex flex-wrap gap-x-2">
                      <span className="text-ink-3">{fieldName(k, lang)}:</span>
                      <span className="font-semibold tabular-nums">
                        {Array.isArray(v)
                          ? t("deal.amend.items", { n: v.length })
                          : typeof v === "object" && v !== null
                            ? JSON.stringify(v)
                            : formatValue(
                                v as string | number | boolean | null,
                                lang,
                                yesNo,
                              )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {a.text ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm font-semibold text-ink-2">
                    {t("deal.amend.text")}
                  </summary>
                  <pre className="mt-2 mb-0 max-h-56 overflow-auto rounded-field bg-bg-2 p-3 font-mono text-xs whitespace-pre-wrap">
                    {a.text}
                  </pre>
                </details>
              ) : null}
              {a.status === "pending" ? (
                <div className="btn-row mt-3">
                  <Button
                    size="s"
                    variant="dark"
                    icon="check"
                    loading={busy === a.id + "accepted"}
                    disabled={busy !== null}
                    onClick={() => void setStatus(a, "accepted")}
                  >
                    {t("deal.amend.accept")}
                  </Button>
                  <Button
                    size="s"
                    icon="x"
                    loading={busy === a.id + "rejected"}
                    disabled={busy !== null}
                    onClick={() => void setStatus(a, "rejected")}
                  >
                    {t("deal.amend.reject")}
                  </Button>
                </div>
              ) : (
                <div className="btn-row mt-3">
                  <Button
                    size="s"
                    variant="ghost"
                    icon="refresh"
                    loading={busy === a.id + "pending"}
                    disabled={busy !== null}
                    onClick={() => void setStatus(a, "pending")}
                  >
                    {t("deal.amend.undo")}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-4 mb-0 flex items-start gap-2 text-xs text-ink-3">
        <Icon name="info" size={14} className="mt-0.5 flex-none" />
        {t("deal.amend.footnote")}
      </p>
    </Card>
  );
}
