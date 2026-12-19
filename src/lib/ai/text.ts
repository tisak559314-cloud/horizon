/**
 * Text layer extraction (Node only): PDF via unpdf (pdf.js), DOCX via mammoth, TXT as UTF-8, images → no text.
 * PDF text items are regrouped into visual lines (same baseline, sorted by x). Cells/columns separated by a
 * visible gap are joined with three spaces, so the heuristics can split "label   value" and table columns.
 * Document contents are never logged.
 */
import type { FileInput } from "./types";

export type FileKind = "pdf" | "image" | "docx" | "text" | "unknown";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** Column separator used inside reconstructed lines. */
export const CELL_SEP = "   ";

export class DocumentReadError extends Error {
  code: "encrypted" | "corrupt" | "unsupported" | "too_large";
  constructor(code: DocumentReadError["code"], message: string) {
    super(message);
    this.name = "DocumentReadError";
    this.code = code;
  }
}

export function fileKind(file: Pick<FileInput, "mimeType" | "filename" | "buffer">): FileKind {
  const mime = (file.mimeType || "").toLowerCase();
  const ext = (file.filename.split(".").pop() || "").toLowerCase();
  const head = file.buffer.subarray(0, 8);
  if (mime === "application/pdf" || ext === "pdf" || head.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  if (mime.includes("wordprocessingml") || ext === "docx") return "docx";
  if (mime.startsWith("text/") || ["txt", "text", "md", "csv"].includes(ext)) return "text";
  return "unknown";
}

export function imageMediaType(file: Pick<FileInput, "mimeType" | "filename" | "buffer">): "image/png" | "image/jpeg" | "image/webp" | "image/gif" | null {
  const b = file.buffer;
  if (b.length > 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (b.length > 3 && b.subarray(0, 3).toString("latin1") === "GIF") return "image/gif";
  const mime = (file.mimeType || "").toLowerCase();
  if (mime === "image/png" || mime === "image/jpeg" || mime === "image/webp" || mime === "image/gif") return mime;
  if (mime === "image/jpg") return "image/jpeg";
  return null;
}

interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

function isTextItem(x: unknown): x is PdfTextItem {
  return typeof x === "object" && x !== null && typeof (x as PdfTextItem).str === "string" && Array.isArray((x as PdfTextItem).transform);
}

/** Regroups pdf.js text items into lines. Exported for tests. */
export function itemsToLines(items: PdfTextItem[]): string[] {
  type Pos = { s: string; x: number; y: number; w: number; size: number };
  const pos: Pos[] = items
    .filter((it) => it.str.trim().length > 0)
    .map((it) => ({
      s: it.str,
      x: it.transform[4],
      y: it.transform[5],
      w: it.width,
      size: Math.abs(it.transform[3]) || it.height || 10,
    }));
  pos.sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Pos[][] = [];
  for (const p of pos) {
    const last = lines[lines.length - 1];
    const tol = Math.max(2, p.size * 0.35);
    if (last && Math.abs(last[0].y - p.y) <= tol) last.push(p);
    else lines.push([p]);
  }
  const out: string[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let s = "";
    let prevEnd: number | null = null;
    for (const p of line) {
      if (prevEnd === null) s = p.s;
      else {
        const gap = p.x - prevEnd;
        const charW = p.size * 0.5;
        if (gap > charW * 2.2) s = s.replace(/\s+$/, "") + CELL_SEP + p.s.replace(/^\s+/, "");
        else if (gap > charW * 0.25 && !s.endsWith(" ") && !p.s.startsWith(" ")) s += " " + p.s;
        else s += p.s;
      }
      prevEnd = p.x + p.w;
    }
    const t = s.replace(/\s+$/, "");
    if (t.trim()) out.push(t);
  }
  return out;
}

async function extractPdf(buffer: Buffer): Promise<string[]> {
  const { getDocumentProxy } = await import("unpdf");
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
  } catch (e) {
    const name = (e as { name?: string })?.name ?? "";
    if (name === "PasswordException") throw new DocumentReadError("encrypted", "PDF is password protected");
    throw new DocumentReadError("corrupt", "PDF cannot be opened");
  }
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const items = (content.items as unknown[]).filter(isTextItem);
    pages.push(itemsToLines(items).join("\n"));
  }
  return pages;
}

export async function extractText(file: FileInput): Promise<{ pages: string[]; pageCount: number; hasTextLayer: boolean }> {
  if (file.buffer.length > MAX_FILE_BYTES) throw new DocumentReadError("too_large", "File is larger than 20 MB");
  const kind = fileKind(file);
  let pages: string[];
  switch (kind) {
    case "pdf":
      pages = await extractPdf(file.buffer);
      break;
    case "docx": {
      const mammoth = await import("mammoth");
      try {
        const res = await mammoth.extractRawText({ buffer: file.buffer });
        pages = [res.value.replace(/\n{3,}/g, "\n\n").trim()];
      } catch {
        throw new DocumentReadError("corrupt", "DOCX cannot be read");
      }
      break;
    }
    case "text":
      pages = file.buffer.toString("utf8").replace(/^﻿/, "").split("\f");
      break;
    case "image":
      pages = [""];
      break;
    default:
      throw new DocumentReadError("unsupported", "Unsupported file type");
  }
  const chars = pages.join("").replace(/\s/g, "").length;
  return { pages, pageCount: pages.length, hasTextLayer: chars >= 20 };
}
