/** Builds Claude content blocks for an uploaded file: PDF → document block, image → image block, DOCX/TXT → text. */
import type { BetaContentBlockParam } from "./client";
import { extractText, fileKind, imageMediaType, MAX_FILE_BYTES } from "./text";
import type { FileInput } from "./types";

function escapeAttr(s: string): string {
  return s.replace(/[<>"&]/g, "_");
}

/**
 * Returns content blocks (document/image first, instructions last) or null if the file cannot be sent.
 * `pagesText` (already extracted) avoids parsing DOCX twice.
 */
export async function fileToContent(file: FileInput, instructions: string, pagesText?: string[]): Promise<BetaContentBlockParam[] | null> {
  if (file.buffer.length > MAX_FILE_BYTES) return null;
  const kind = fileKind(file);
  if (kind === "pdf") {
    return [
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: file.buffer.toString("base64") }, title: escapeAttr(file.filename).slice(0, 200) },
      { type: "text", text: instructions },
    ];
  }
  if (kind === "image") {
    const media = imageMediaType(file);
    if (!media) return null;
    return [
      { type: "image", source: { type: "base64", media_type: media, data: file.buffer.toString("base64") } },
      { type: "text", text: instructions },
    ];
  }
  if (kind === "docx" || kind === "text") {
    const pages = pagesText ?? (await extractText(file)).pages;
    const body = pages.map((p, i) => `<page number="${i + 1}">\n${p}\n</page>`).join("\n");
    return [
      { type: "text", text: `<document filename="${escapeAttr(file.filename)}">\n${body}\n</document>` },
      { type: "text", text: instructions },
    ];
  }
  return null;
}
