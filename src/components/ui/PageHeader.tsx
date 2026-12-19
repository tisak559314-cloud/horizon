import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "./Icon";
import { cx } from "./utils";

export interface PageHeaderProps {
  title: ReactNode;
  /** Small pill above the title. */
  eyebrow?: ReactNode;
  /** Back link (always give a way back on pages not reached from the menu). */
  back?: { href: string; label: string };
  /** Buttons on the right (wrap below on phones). */
  actions?: ReactNode;
  /** Extra row under the title (badges, countdown…). */
  meta?: ReactNode;
  className?: string;
}

/**
 * One-line page header: optional back link, title, actions. Short — no subtitle slogans.
 */
export function PageHeader({ title, eyebrow, back, actions, meta, className }: PageHeaderProps) {
  return (
    <header className={cx("grid gap-3 pt-6 pb-5 md:pt-10 md:pb-7", className)}>
      {back ? (
        <Link href={back.href} className="no-print inline-flex min-h-10 w-fit items-center gap-2 rounded-full pr-3 text-sm font-semibold text-ink-3 hover:text-ink">
          <Icon name="arrow-left" size={18} />
          {back.label}
        </Link>
      ) : null}
      {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="h1 min-w-0 break-words">{title}</h1>
        {actions ? <div className="btn-row no-print">{actions}</div> : null}
      </div>
      {meta ? <div className="flex flex-wrap items-center gap-2">{meta}</div> : null}
    </header>
  );
}
