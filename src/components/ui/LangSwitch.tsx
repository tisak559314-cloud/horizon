"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Lang } from "@/lib/types";
import { useI18n } from "@/lib/i18n";

const LANGS: Lang[] = ["ru", "uz", "en"];

/** Flags are drawn as SVG (emoji flags don't render on Windows). */
const FLAGS: Record<Lang, ReactNode> = {
  ru: (
    <>
      <rect width="24" height="16" fill="#fff" />
      <rect y="5.33" width="24" height="5.34" fill="#1c57c7" />
      <rect y="10.67" width="24" height="5.33" fill="#d52b1e" />
    </>
  ),
  uz: (
    <>
      <rect width="24" height="16" fill="#fff" />
      <rect width="24" height="5" fill="#0099b5" />
      <rect y="11" width="24" height="5" fill="#1eb53a" />
      <rect y="5" width="24" height=".7" fill="#ce1126" />
      <rect y="10.3" width="24" height=".7" fill="#ce1126" />
      <circle cx="4.6" cy="2.5" r="1.5" fill="#fff" />
      <circle cx="5.2" cy="2.5" r="1.3" fill="#0099b5" />
    </>
  ),
  en: (
    <>
      <rect width="24" height="16" fill="#1f3b8f" />
      <path d="M0 0l24 16M24 0L0 16" stroke="#fff" strokeWidth="3.2" />
      <path d="M0 0l24 16M24 0L0 16" stroke="#d52b1e" strokeWidth="1.2" />
      <path d="M12 0v16M0 8h24" stroke="#fff" strokeWidth="5.2" />
      <path d="M12 0v16M0 8h24" stroke="#d52b1e" strokeWidth="3" />
    </>
  ),
};

/** Flag of a language (RU / UZ / EN) as a small rounded SVG. */
export function Flag({ lang }: { lang: Lang }) {
  return (
    <svg className="lang-flag" viewBox="0 0 24 16" aria-hidden="true" focusable="false">
      {FLAGS[lang]}
    </svg>
  );
}

/**
 * White pill with flag + code; opens a list of three languages with flags.
 * @param onChange called after the UI language changes (e.g. to persist it on the server).
 */
export function LangSwitch({ onChange, compact }: { onChange?: (l: Lang) => void; compact?: boolean }) {
  const { lang, setLang, t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="dropdown" ref={ref}>
      <button
        ref={btnRef}
        type="button"
        className="lang-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={t(`lang.${lang}`)}
        onClick={() => setOpen((o) => !o)}
      >
        <Flag lang={lang} />
        {!compact && <span className="lang-code">{t(`lang.short.${lang}`)}</span>}
        <span className="lang-chev" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="dropdown-menu" role="menu" id={menuId} style={{ minWidth: 180 }}>
          {LANGS.map((l) => (
            <button
              key={l}
              type="button"
              role="menuitemradio"
              aria-checked={l === lang}
              aria-current={l === lang ? "true" : undefined}
              lang={l}
              className="dropdown-item"
              onClick={() => {
                setLang(l);
                setOpen(false);
                onChange?.(l);
                btnRef.current?.focus();
              }}
            >
              <Flag lang={l} />
              {t(`lang.${l}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
