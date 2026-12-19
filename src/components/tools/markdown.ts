/**
 * Markdown-light parser for chat answers: paragraphs, bullet / numbered lists, **bold**, "### heading" (rendered bold).
 * Produces a tiny AST rendered by React (no HTML injection). Pure — tested in tools.test.ts.
 */

export type Inline = { text: string; bold: boolean };
export type Block =
  | { kind: "p"; lines: Inline[][] }
  /** "Срок подачи: 18.11 + 10 дн. = 28.11 …" — a calculation, shown as a row: label · expression. */
  | { kind: "calc"; label: string; expr: string }
  /** The service footnote («Демо-режим: …», «Demo mode: …») — small grey line under the answer. */
  | { kind: "note"; text: string }
  | { kind: "h"; inline: Inline[] }
  | { kind: "ul"; items: Inline[][] }
  | { kind: "ol"; items: Inline[][]; start: number };

/** Split "a **b** c" into segments. An unclosed "**" (still streaming) is shown as plain text. */
export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), bold: false });
  return out.length ? out : [{ text: "", bold: false }];
}

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*)$/;

export function parseMarkdownLight(src: string): Block[] {
  const blocks: Block[] = [];
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  let para: Inline[][] = [];
  const flush = () => {
    if (para.length) blocks.push(special(para) ?? { kind: "p", lines: para });
    para = [];
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) {
      flush();
      continue;
    }
    const h = HEADING.exec(line);
    if (h) {
      flush();
      blocks.push({ kind: "h", inline: parseInline(h[1].replace(/\*\*/g, "")) });
      continue;
    }
    const b = BULLET.exec(line);
    if (b) {
      flush();
      const prev = blocks[blocks.length - 1];
      if (prev && prev.kind === "ul") prev.items.push(parseInline(b[1]));
      else blocks.push({ kind: "ul", items: [parseInline(b[1])] });
      continue;
    }
    const n = NUMBERED.exec(line);
    if (n) {
      flush();
      const prev = blocks[blocks.length - 1];
      if (prev && prev.kind === "ol") prev.items.push(parseInline(n[2]));
      else blocks.push({ kind: "ol", items: [parseInline(n[2])], start: Number(n[1]) });
      continue;
    }
    // continuation of a list item (indented line right after a list)
    const prev = blocks[blocks.length - 1];
    if (!para.length && prev && (prev.kind === "ul" || prev.kind === "ol") && /^\s{2,}\S/.test(raw)) {
      const items = prev.items;
      items[items.length - 1] = [...items[items.length - 1], { text: " ", bold: false }, ...parseInline(line.trim())];
      continue;
    }
    para.push(parseInline(line));
  }
  flush();
  return blocks;
}

const NOTE = /^(Демо-режим|Demo rejim|Demo mode)\s*:/i;
const CALC = /^([^:=]{2,40}):\s+(.*\d.*\s=\s.*\d.*)$/;

/** A one-line paragraph that is a calculation, or the footnote paragraph. Bold markup disqualifies a calc line. */
function special(lines: Inline[][]): Block | null {
  const plain = lines.map((ln) => ln.map((p) => p.text).join("")).join(" ").trim();
  if (NOTE.test(plain) && lines.every((ln) => ln.every((p) => !p.bold))) return { kind: "note", text: plain };
  if (lines.length === 1 && lines[0].every((p) => !p.bold)) {
    const m = CALC.exec(plain);
    if (m) return { kind: "calc", label: m[1].trim(), expr: m[2].trim() };
  }
  return null;
}

const ACTION_LABEL = /^\s*(Что сделать|Что делать|Nima qilish kerak|What to do)\s*:?\s*$/i;

/**
 * Finds a bold «Что сделать:» / «Nima qilish kerak:» / «What to do:» inside a line and splits the line there:
 * what comes before, the label (with its colon) and the action text after. Null when there is no such label.
 */
export function splitAction(parts: Inline[]): { before: Inline[]; label: string; after: Inline[] } | null {
  const i = parts.findIndex((p) => p.bold && ACTION_LABEL.test(p.text));
  if (i < 0) return null;
  const label = parts[i].text.trim().replace(/:?$/, ":");
  const before = parts.slice(0, i).map((p, k, a) => (k === a.length - 1 ? { ...p, text: p.text.replace(/\s+$/, "") } : p)).filter((p) => p.text);
  const after = parts.slice(i + 1).map((p, k) => (k === 0 ? { ...p, text: p.text.replace(/^\s+/, "") } : p)).filter((p) => p.text);
  if (!after.length) return null;
  return { before, label, after };
}
