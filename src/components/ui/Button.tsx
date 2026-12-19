"use client";
import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Icon, type IconName } from "./Icon";
import { Spinner } from "./Spinner";
import { cx } from "./utils";

export type ButtonVariant = "dark" | "white" | "lime" | "ghost" | "danger";
export type ButtonSize = "s" | "m" | "l";

interface BaseProps {
  /** dark = primary action (one per screen); white = secondary; lime = primary on dark backgrounds; ghost = quiet; danger = destructive. */
  variant?: ButtonVariant;
  /** s = 40px, m = 48px (default), l = 58px. */
  size?: ButtonSize;
  /** Shows a spinner and disables the button. */
  loading?: boolean;
  /** Full width. */
  block?: boolean;
  /** Leading icon. */
  icon?: IconName;
  /** Trailing arrow "→" that slides on hover. */
  arrow?: boolean;
  /** Icon-only round button; pass `aria-label`. */
  iconOnly?: boolean;
  className?: string;
  children?: ReactNode;
}

type AsButton = BaseProps & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "children"> & { href?: undefined; ref?: Ref<HTMLButtonElement> };
type AsLink = BaseProps & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "children" | "href"> & { href: string; disabled?: boolean; ref?: Ref<HTMLAnchorElement> };

export type ButtonProps = AsButton | AsLink;

/**
 * Pill button (Unbounded, uppercase). Renders a Next `<Link>` when `href` is given.
 * @example <Button variant="dark" arrow onClick={save}>Сохранить</Button>
 * @example <Button href="/deals/new" variant="white" icon="plus">Новая сделка</Button>
 */
export function Button(props: ButtonProps) {
  const { variant = "white", size = "m", loading = false, block, icon, arrow, iconOnly, className, children } = props;
  const cls = cx(
    "btn",
    `btn-${variant}`,
    size !== "m" && `btn-${size}`,
    block && "btn-block",
    iconOnly && "btn-icon",
    className,
  );
  const iconSize = size === "l" ? 20 : size === "s" ? 16 : 18;
  const inner = (
    <>
      {loading ? <Spinner size={iconSize - 2} /> : icon ? <Icon name={icon} size={iconSize} /> : null}
      {children}
      {arrow && !iconOnly ? <span className="arrow" aria-hidden="true">→</span> : null}
    </>
  );

  if (props.href !== undefined) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { variant: _v, size: _s, loading: _l, block: _b, icon: _i, arrow: _a, iconOnly: _o, className: _c, children: _ch, href, disabled, ref, ...rest } = props;
    return (
      <Link
        href={href}
        ref={ref}
        className={cls}
        aria-disabled={disabled || loading ? true : undefined}
        aria-busy={loading || undefined}
        tabIndex={disabled ? -1 : undefined}
        {...rest}
      >
        {inner}
      </Link>
    );
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { variant: _v, size: _s, loading: _l, block: _b, icon: _i, arrow: _a, iconOnly: _o, className: _c, children: _ch, type = "button", disabled, ref, ...rest } = props;
  return (
    <button ref={ref} type={type} className={cls} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {inner}
    </button>
  );
}
