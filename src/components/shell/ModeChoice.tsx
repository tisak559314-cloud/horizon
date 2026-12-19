"use client";
import Link from "next/link";
import type { DealMode } from "@/lib/types";
import { useT } from "@/lib/i18n";
import { Icon } from "@/components/ui/Icon";
import { Sticker } from "@/components/ui/Sticker";
import { cx } from "@/components/ui/utils";

const MODES: Array<{ mode: DealMode; tone: string; sticker: "calendar" | "shield" }> = [
  { mode: "roadmap", tone: "t-lime", sticker: "calendar" },
  { mode: "check", tone: "t-blue", sticker: "shield" },
];

/**
 * Two big tiles: «Роадмап: только аккредитив → сроки» / «Сверка: аккредитив + документы → отчёт» (same names as the deal badges).
 * Link mode (`hrefFor`) for empty states, radio mode (`value` + `onSelect`) for the new-deal form.
 * `compact`: once a mode is chosen the tiles shrink to a two-option switch, so the upload step stays on the first screen.
 * `disabled`: the deal already exists (its mode cannot change) — the switch stays visible but cannot be flipped.
 */
export function ModeChoice({
  value, onSelect, hrefFor, compact, disabled, className,
}: { value?: DealMode | null; onSelect?: (m: DealMode) => void; hrefFor?: (m: DealMode) => string; compact?: boolean; disabled?: boolean; className?: string }) {
  const t = useT();
  const radio = !!onSelect;

  if (compact && radio) {
    return (
      <div role="radiogroup" aria-label={t("new.step1")} aria-disabled={disabled || undefined} className={cx("mode-switch", className)}>
        {MODES.map(({ mode, tone, sticker }) => {
          const selected = value === mode;
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              className={cx("mode-opt", selected && tone)}
              onClick={() => onSelect?.(mode)}
            >
              <Sticker name={sticker} size={38} className="mode-opt-art" />
              <span className="grid min-w-0 gap-0.5 text-left">
                <span className="mode-opt-title">{t(`choice.${mode}.title`)}</span>
                <span className="mode-opt-text">{t(`choice.${mode}.text`)}</span>
              </span>
              <span className="mode-opt-mark" aria-hidden="true">
                {selected ? <Icon name="check" size={16} stroke={2.6} /> : null}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div role={radio ? "radiogroup" : undefined} aria-label={radio ? t("new.step1") : undefined} className={cx("grid gap-3.5 md:grid-cols-2", className)}>
      {MODES.map(({ mode, tone, sticker }) => {
        const selected = value === mode;
        const dimmed = radio && value && !selected;
        const inner = (
          <>
            <span className="tile-title">{t(`choice.${mode}.title`)}</span>
            <span className="tile-text">{t(`choice.${mode}.text`)}</span>
            <span className="tile-go">
              <span className="circ" aria-hidden="true">
                <Icon name={radio && selected ? "check" : "arrow-right"} size={18} />
              </span>
              {t(`choice.${mode}.go`)}
            </span>
            <Sticker name={sticker} size="30%" className="tile-art" />
          </>
        );
        const cls = cx("tile text-left", tone, radio && selected && "outline-[3px] outline-offset-4 outline-ink", dimmed && "opacity-60");
        if (hrefFor)
          return (
            <Link key={mode} href={hrefFor(mode)} className={cls} style={{ minHeight: 230 }}>
              {inner}
            </Link>
          );
        return (
          <button key={mode} type="button" role="radio" aria-checked={selected} className={cls} style={{ minHeight: 230 }} onClick={() => onSelect?.(mode)}>
            {inner}
          </button>
        );
      })}
    </div>
  );
}
