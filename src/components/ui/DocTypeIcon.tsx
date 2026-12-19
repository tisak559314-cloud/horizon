import type { ReactNode } from "react";
import type { DocType } from "@/lib/types";
import { cx } from "./utils";

/** Line drawings (24×24, stroke 1.9) per document type. */
const GLYPH: Record<DocType, ReactNode> = {
  // LC: document with a bank column
  LC: <><path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z" /><path d="M14 3v5h5" /><path d="M8.5 17.5h7M9 11.5l3-2 3 2M9.5 12v3.5M14.5 12v3.5" /></>,
  // amendment: document with a pencil
  LC_AMENDMENT: <><path d="M13 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21H11" /><path d="M13 3v5h5v2" /><path d="M8.5 12h4M8.5 15.5h2.5" /><path d="M14 21h2l5-5-2-2-5 5z" /></>,
  // invoice: receipt with $
  INVOICE: <><path d="M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 21z" /><path d="M14 8.2c-.4-.8-1.2-1.2-2-1.2-1.2 0-2 .7-2 1.6 0 2.2 4 1.2 4 3.4 0 .9-.9 1.6-2 1.6-.9 0-1.7-.4-2.1-1.2M12 6v1M12 13.6v1" /><path d="M9 17.5h6" /></>,
  // packing list: box with list
  PACKING_LIST: <><path d="M3.5 8 12 4l8.5 4v8.5L12 20.5 3.5 16.5z" /><path d="M3.5 8 12 12l8.5-4M12 12v8.5" /><path d="M7.5 6l8.5 4" /></>,
  // CMR: truck
  CMR: <><path d="M2.5 6.5h11v9.5h-11zM13.5 9.5h4l3 3.5V16h-7" /><circle cx="6.5" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>,
  // certificate of origin: rosette
  CERT_ORIGIN: <><circle cx="12" cy="9.5" r="5.5" /><path d="m9 14.3-1.5 6.2 4.5-2 4.5 2-1.5-6.2" /><path d="M10 9.5l1.4 1.4L14 8.3" /></>,
  // bill of lading: ship
  BILL_OF_LADING: <><path d="M3 15.5h18l-2.5 4.5h-13z" /><path d="M5.5 15.5V10h13v5.5M9 10V6h6v4M12 3v3" /></>,
  // air waybill: plane
  AIR_WAYBILL: <path d="M10.5 21 12 17l-2-1-5 2v-2l5-4V7.5a2 2 0 0 1 4 0V12l5 4v2l-5-2-2 1 1.5 4z" />,
  // insurance: umbrella
  INSURANCE: <><path d="M3 12a9 9 0 0 1 18 0z" /><path d="M12 12v6.5a2 2 0 0 1-4 0" /><path d="M12 3v.5" /></>,
  // inspection: magnifier over document
  INSPECTION: <><path d="M12 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21H10" /><path d="M8.5 8h6M8.5 11.5h3" /><circle cx="15.5" cy="15" r="3.5" /><path d="m18 17.5 2.5 2.5" /></>,
  OTHER: <><path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z" /><path d="M14 3v5h5M8.5 12.5h7M8.5 16h5" /></>,
};

/** Tile colours per type (used by the `boxed` variant). */
const TILE: Record<DocType, string> = {
  LC: "#c8f24a",
  LC_AMENDMENT: "#c8f24a",
  INVOICE: "#7df0c0",
  PACKING_LIST: "#ffd36e",
  CMR: "#9db8ff",
  CERT_ORIGIN: "#ffa3d9",
  BILL_OF_LADING: "#9db8ff",
  AIR_WAYBILL: "#9db8ff",
  INSURANCE: "#d9ccff",
  INSPECTION: "#d9ccff",
  OTHER: "#e4e8f2",
};

export interface DocTypeIconProps {
  docType: DocType;
  /** Glyph size in px (default 22). */
  size?: number;
  /** Coloured rounded square with a black outline around the glyph. */
  boxed?: boolean;
  /** Accessible name; decorative when omitted. */
  label?: string;
  className?: string;
}

/**
 * Line icon for a document type.
 * @example <DocTypeIcon docType="PACKING_LIST" boxed label={t("doctype.PACKING_LIST")} />
 */
export function DocTypeIcon({ docType, size = 22, boxed, label, className }: DocTypeIconProps) {
  const svg = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label && !boxed ? "img" : undefined}
      aria-label={!boxed ? label : undefined}
      aria-hidden={label && !boxed ? undefined : true}
      className={boxed ? undefined : className}
      focusable="false"
    >
      {GLYPH[docType] ?? GLYPH.OTHER}
    </svg>
  );
  if (!boxed) return svg;
  const box = Math.round(size * 2);
  return (
    <span
      className={cx("ico-tile", className)}
      style={{ width: box, height: box, borderRadius: Math.round(box * 0.3), background: TILE[docType] ?? TILE.OTHER }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {svg}
    </span>
  );
}
