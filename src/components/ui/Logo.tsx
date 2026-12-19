import Link from "next/link";
import type { CSSProperties } from "react";
import { cx } from "./utils";

// xl: the word is ≈2.64em wide (measured: 257px at 97.5px), so 32.2vw makes it ≈85% of a phone's width
// (318px at 375, 271px at 320, 365px at 430); the 15rem cap keeps desktop as it was
const SIZES = { s: "1.45rem", m: "2rem", l: "3.2rem", xl: "clamp(5.2rem, 32.2vw, 15rem)" } as const;

export interface LogoProps {
  /** s = nav (default), m, l, xl = landing hero (almost edge-to-edge on phones). */
  size?: keyof typeof SIZES;
  /** Wrap in a link (e.g. "/"). */
  href?: string;
  /** Accessible name for the link; default "aniq". */
  label?: string;
  className?: string;
  style?: CSSProperties;
  /** Render as <h1> (hero). */
  asHeading?: boolean;
}

/**
 * Wordmark «aniq» — Unbounded 900, lowercase; the «q» is lime with a black outline.
 */
export function Logo({ size = "s", href, label = "aniq", className, style, asHeading }: LogoProps) {
  const word = (
    <span className={cx("logo-word", className)} style={{ fontSize: SIZES[size], ...style }} aria-hidden={href ? true : undefined}>
      ani<span className="q">q</span>
    </span>
  );
  if (href) {
    return (
      <Link href={href} className="logo-link" aria-label={label}>
        {word}
      </Link>
    );
  }
  if (asHeading) {
    return (
      <h1 className="m-0" aria-label={label}>
        {word}
      </h1>
    );
  }
  return word;
}
