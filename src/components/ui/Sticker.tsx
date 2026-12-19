import type { CSSProperties, ReactNode } from "react";
import { cx } from "./utils";

export type StickerName = "document" | "stamp" | "coin" | "calendar" | "truck" | "shield" | "bell" | "check";

const K = "#0a0b10";
const SW = 3;

/** Draws `shape` twice: a dark underlay shifted down by 6px (volume without gloss) and the coloured face. */
function Layered({ shape, fill, dy = 6 }: { shape: (fill: string, stroke?: boolean) => ReactNode; fill: string; dy?: number }) {
  return (
    <>
      <g transform={`translate(0 ${dy})`}>{shape(K, false)}</g>
      {shape(fill, true)}
    </>
  );
}

const ART: Record<StickerName, { vb: string; node: ReactNode }> = {
  document: {
    vb: "0 0 120 140",
    node: (
      <>
        <Layered
          fill="#fff"
          shape={(f, s) => <path d="M14 8h62l30 30v88a6 6 0 0 1-6 6H14a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z" fill={f} stroke={s ? K : "none"} strokeWidth={SW} strokeLinejoin="round" />}
        />
        <path d="M76 8v24a6 6 0 0 0 6 6h24" fill="#d5e0ff" stroke={K} strokeWidth={SW} strokeLinejoin="round" />
        <rect x="22" y="30" width="38" height="8" rx="4" fill={K} />
        <rect x="22" y="52" width="70" height="7" rx="3.5" fill="#c3cbe0" />
        <rect x="22" y="68" width="62" height="7" rx="3.5" fill="#c3cbe0" />
        <rect x="22" y="84" width="70" height="10" rx="5" fill="#c8f24a" stroke={K} strokeWidth="2" />
        <rect x="22" y="104" width="44" height="7" rx="3.5" fill="#c3cbe0" />
      </>
    ),
  },
  stamp: {
    vb: "0 0 120 130",
    node: (
      <>
        <Layered
          fill="#ff7ac6"
          shape={(f, s) => (
            <g fill={f} stroke={s ? K : "none"} strokeWidth={SW} strokeLinejoin="round">
              <circle cx="60" cy="24" r="16" />
              <path d="M50 38h20l4 34H46z" />
              <rect x="14" y="72" width="92" height="22" rx="8" />
            </g>
          )}
        />
        <rect x="8" y="100" width="104" height="20" rx="6" fill="#7a5cff" stroke={K} strokeWidth={SW} />
        <path d="M24 110h72" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeDasharray="2 9" />
        <path d="M52 16c3-4 8-6 13-5" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".6" />
      </>
    ),
  },
  coin: {
    vb: "0 0 120 126",
    node: (
      <>
        <Layered fill="#c8f24a" shape={(f, s) => <circle cx="60" cy="58" r="50" fill={f} stroke={s ? K : "none"} strokeWidth={SW} />} />
        <circle cx="60" cy="58" r="37" fill="none" stroke={K} strokeWidth="2.5" strokeDasharray="4 6" />
        <text x="60" y="72" textAnchor="middle" fontFamily="var(--font-display)" fontWeight="900" fontSize="40" fill={K}>$</text>
      </>
    ),
  },
  calendar: {
    vb: "0 0 130 130",
    node: (
      <>
        <Layered fill="#fff" shape={(f, s) => <rect x="8" y="16" width="114" height="104" rx="16" fill={f} stroke={s ? K : "none"} strokeWidth={SW} />} />
        <path d="M8 32a16 16 0 0 1 16-16h82a16 16 0 0 1 16 16v14H8z" fill="#2d5bff" stroke={K} strokeWidth={SW} strokeLinejoin="round" />
        <rect x="34" y="6" width="10" height="22" rx="5" fill="#c8f24a" stroke={K} strokeWidth="2.5" />
        <rect x="86" y="6" width="10" height="22" rx="5" fill="#c8f24a" stroke={K} strokeWidth="2.5" />
        <text x="65" y="102" textAnchor="middle" fontFamily="var(--font-display)" fontWeight="900" fontSize="46" letterSpacing="-3" fill={K}>10</text>
      </>
    ),
  },
  truck: {
    vb: "0 0 160 112",
    node: (
      <>
        <Layered
          fill="#2d5bff"
          shape={(f, s) => (
            <g fill={f} stroke={s ? K : "none"} strokeWidth={SW} strokeLinejoin="round">
              <rect x="6" y="14" width="92" height="64" rx="8" />
            </g>
          )}
        />
        <g transform="translate(0 6)"><path d="M98 34h28l24 22v22H98z" fill={K} /></g>
        <path d="M98 34h28l24 22v22H98z" fill="#c8f24a" stroke={K} strokeWidth={SW} strokeLinejoin="round" />
        <path d="M110 42h13l13 12h-26z" fill="#fff" stroke={K} strokeWidth="2.5" strokeLinejoin="round" />
        <rect x="20" y="30" width="44" height="8" rx="4" fill="#fff" opacity=".9" />
        <rect x="20" y="46" width="28" height="8" rx="4" fill="#fff" opacity=".6" />
        <circle cx="34" cy="88" r="14" fill="#fff" stroke={K} strokeWidth={SW} />
        <circle cx="34" cy="88" r="5" fill={K} />
        <circle cx="124" cy="88" r="14" fill="#fff" stroke={K} strokeWidth={SW} />
        <circle cx="124" cy="88" r="5" fill={K} />
      </>
    ),
  },
  shield: {
    vb: "0 0 110 136",
    node: (
      <>
        <Layered fill="#16b97a" shape={(f, s) => <path d="M55 8 12 24v34c0 30 18 52 43 62 25-10 43-32 43-62V24L55 8z" fill={f} stroke={s ? K : "none"} strokeWidth={SW} strokeLinejoin="round" />} />
        <path d="m34 62 15 15 27-29" stroke="#fff" strokeWidth="10" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  bell: {
    vb: "0 0 120 134",
    node: (
      <>
        <Layered
          fill="#f5a524"
          shape={(f, s) => <path d="M60 12c-22 0-36 17-36 38v26L12 96v8h96v-8L96 76V50c0-21-14-38-36-38z" fill={f} stroke={s ? K : "none"} strokeWidth={SW} strokeLinejoin="round" />}
        />
        <path d="M46 112a14 14 0 0 0 28 0z" fill="#fff" stroke={K} strokeWidth={SW} strokeLinejoin="round" />
        <circle cx="60" cy="10" r="7" fill="#c8f24a" stroke={K} strokeWidth="2.5" />
        <circle cx="96" cy="26" r="14" fill="#ef4b4b" stroke={K} strokeWidth={SW} />
        <text x="96" y="32" textAnchor="middle" fontFamily="var(--font-display)" fontWeight="900" fontSize="16" fill="#fff">3</text>
        <path d="M40 46c2-10 9-17 19-19" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".55" />
      </>
    ),
  },
  check: {
    vb: "0 0 120 126",
    node: (
      <>
        <Layered fill="#c8f24a" shape={(f, s) => <circle cx="60" cy="58" r="50" fill={f} stroke={s ? K : "none"} strokeWidth={SW} />} />
        <path d="m36 60 16 16 32-34" stroke={K} strokeWidth="11" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
};

export interface StickerProps {
  name: StickerName;
  /** Width in px or any CSS length; height follows the artwork. Default 120. */
  size?: number | string;
  /** Mirror horizontally (text stays readable) — stickers on opposite sides lean towards the center. */
  flip?: boolean;
  /** Gentle float animation (disabled with prefers-reduced-motion). */
  float?: "a" | "b";
  /** Position absolutely (use style for top/left/right/bottom). */
  absolute?: boolean;
  /** Rotation in degrees. */
  rotate?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Decorative flat sticker: black 3px outline + dark offset underlay. Always aria-hidden.
 * @example <Sticker name="calendar" size={140} float="a" absolute style={{ left: "4%", top: "30%" }} />
 */
export function Sticker({ name, size = 120, flip, float, absolute, rotate, className, style }: StickerProps) {
  const art = ART[name];
  return (
    <span
      className={cx("sticker", absolute && "is-abs", flip && "flip", float && `float-${float}`, className)}
      style={{ width: size, transform: rotate ? `rotate(${rotate}deg)` : undefined, ...style }}
      aria-hidden="true"
    >
      <svg viewBox={art.vb} xmlns="http://www.w3.org/2000/svg" focusable="false">
        {art.node}
      </svg>
    </span>
  );
}
