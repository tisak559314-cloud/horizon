import Link from "next/link";
import type { CSSProperties, ElementType, ReactNode } from "react";
import { cx } from "./utils";

export type CardTone = "white" | "dark" | "lime" | "blue" | "soft" | "outline";

export interface CardProps {
  /** white (default) · dark · lime (black outline) · blue · soft (bg-2, no shadow) · outline (white + 1.5px black). */
  tone?: CardTone;
  /** s = compact padding / radius-m; m = default. */
  pad?: "s" | "m" | "none";
  /** No shadow. */
  flat?: boolean;
  /** Makes the whole card a link with a hover lift. */
  href?: string;
  /** Element to render (section, article, li…). Ignored when `href` is set. */
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

/**
 * White rounded card with a thin line and a soft neutral shadow.
 * @example <Card tone="dark" pad="s">…</Card>
 */
export function Card({ tone = "white", pad = "m", flat, href, as, className, style, children, ...aria }: CardProps) {
  const cls = cx(
    "card",
    tone !== "white" && `card-${tone}`,
    pad === "s" && "card-s",
    flat && "card-flat",
    href && "card-link block",
    className,
  );
  const padStyle = pad === "none" ? { padding: 0, ...style } : style;
  if (href) {
    return (
      <Link href={href} className={cls} style={padStyle} {...aria}>
        {children}
      </Link>
    );
  }
  const Tag = (as ?? "div") as ElementType;
  return (
    <Tag className={cls} style={padStyle} {...aria}>
      {children}
    </Tag>
  );
}
