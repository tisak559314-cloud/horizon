import type { ReactNode } from "react";
import { Sticker, type StickerName } from "./Sticker";
import { cx } from "./utils";

export interface EmptyStateProps {
  title: ReactNode;
  /** One short line; skip if it doesn't help to act. */
  text?: ReactNode;
  /** Decorative sticker above the title. */
  sticker?: StickerName;
  /** Buttons. */
  action?: ReactNode;
  className?: string;
}

/**
 * Empty state: sticker, title, one line, action.
 * @example <EmptyState sticker="document" title="Документов нет" action={<Button …/>} />
 */
export function EmptyState({ title, text, sticker = "document", action, className }: EmptyStateProps) {
  return (
    <div className={cx("grid justify-items-center gap-3 px-4 py-10 text-center", className)}>
      <Sticker name={sticker} size={96} rotate={-6} />
      <h3 className="h3 mt-3">{title}</h3>
      {text ? <p className="m-0 max-w-[34em] text-ink-3">{text}</p> : null}
      {action ? <div className="btn-row mt-2 justify-center">{action}</div> : null}
    </div>
  );
}
