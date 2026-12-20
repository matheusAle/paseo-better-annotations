/**
 * Text shaping for annotations. Pure functions, no DOM and no React Native.
 *
 * `normalize` and the conversation-context budget are adapted from
 * paseo-quote; see NOTICE.md.
 */

import type { Annotation } from "../shared/annotations";

/**
 * Every annotation as a block in the shape Paseo sends annotated browser
 * elements in (`<browser-element …> … feedback: …`), so the agent reads every
 * kind of annotation the same way. A passage in a file names the file and,
 * when known, its source lines.
 */
export function formatAnnotations(annotations: readonly Annotation[]): string {
  return annotations
    .map(({ quote, code, anchor, file, comment }) => {
      const parts = [`text: ${JSON.stringify(code ? normalize(quote) : normalize(quote).trim())}`];
      if (code) parts.push(`code: ${code.language ?? "true"}`);
      const feedback = comment.trim();
      if (feedback) parts.push(`feedback: ${feedback.replace(/\n/g, "\n  ")}`);
      const tag = file ? "file-selection" : "chat-selection";
      const attributes = file
        ? ` path=${JSON.stringify(file.path)}${file.lines ? ` lines="${lineLabel(file.lines)}"` : ""}`
        : anchor && anchor.role !== "other"
          ? ` from="${anchor.role}"`
          : "";
      return [`<${tag}${attributes}>`, ...parts.map((part) => `  ${part}`), `</${tag}>`].join("\n");
    })
    .join("\n\n");
}

/** `12` for one line, `12-18` for several. */
export function lineLabel(lines: { start: number; end: number }): string {
  return lines.start === lines.end ? String(lines.start) : `${lines.start}-${lines.end}`;
}

/** Where a file passage came from, for lists: `docs/plan.md:12-18`. */
export function fileLabel(file: { path: string; lines: { start: number; end: number } | null }): string {
  return file.lines ? `${file.path}:${lineLabel(file.lines)}` : file.path;
}

/**
 * The 1-based source lines a rendered passage comes from, or null when it is
 * not in the source. Letters and digits are compared, so Markdown syntax does
 * not get in the way; link targets and HTML tags are skipped, since the
 * rendered text never shows them. The first occurrence wins.
 */
export function sourceLines(source: string, rendered: string): { start: number; end: number } | null {
  const needle = squash(rendered);
  if (!needle) return null;
  let haystack = "";
  const offsets: number[] = [];
  for (let index = 0; index < source.length; ) {
    const skipTo = hiddenSyntaxEnd(source, index);
    if (skipTo > index) {
      index = skipTo;
      continue;
    }
    const point = source.codePointAt(index)!;
    const char = String.fromCodePoint(point);
    for (const lower of char.toLowerCase()) {
      if (!SQUASH_KEEP.test(lower)) continue;
      haystack += lower;
      offsets.push(index);
    }
    index += char.length;
  }
  const at = haystack.indexOf(needle);
  if (at < 0) return null;
  const lineAt = (offset: number) => source.slice(0, offset).split("\n").length;
  return { start: lineAt(offsets[at]!), end: lineAt(offsets[at + needle.length - 1]!) };
}

/**
 * The offset of the occurrence of `needle` in `text` that starts closest to
 * `near`, or -1 when there is none.
 */
export function nearestOccurrence(text: string, needle: string, near: number): number {
  if (!needle) return -1;
  let best = -1;
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) {
    if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at;
    if (at > near) break;
  }
  return best;
}

/** The language a file's extension names, for the `code:` line of a passage. */
export function languageOf(path: string): string | null {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : null;
}

const SQUASH_KEEP = /^[\p{L}\p{N}]$/u;

/** Past a link target `](…)` or an HTML tag that starts at `index`; `index` otherwise. */
function hiddenSyntaxEnd(source: string, index: number): number {
  const char = source[index];
  if (char === "]" && source[index + 1] === "(") {
    const close = source.indexOf(")", index + 2);
    if (close > 0 && !source.slice(index + 2, close).includes("\n")) return close + 1;
  }
  if (char === "<") {
    const close = source.indexOf(">", index + 1);
    if (close > 0 && /^\/?[A-Za-z][^<>\n]*$/.test(source.slice(index + 1, close))) return close + 1;
  }
  return index;
}

/** Where `block` lands after `existing` text: always its own paragraph. */
export function paragraphAfter(existing: string, block: string): string {
  if (!existing.trim()) return block;
  if (existing.endsWith("\n\n")) return block;
  if (existing.endsWith("\n")) return `\n${block}`;
  return `\n\n${block}`;
}

/** Letters and digits only, lowercased: rendered text against its Markdown source. */
function squash(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function annotationLabel(count: number): string {
  return count === 1 ? "1 annotation" : `${count} annotations`;
}

/**
 * One short line of the passage, for lists and titles. Selected list items
 * bring their rendered markers along on lines of their own; those go.
 */
export function excerpt(text: string, limit: number): string {
  const line = text
    .replace(/^\s*(?:[•◦▪‣·]|\d+[.)])\s*$/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return line.length > limit ? `${line.slice(0, limit - 1).trimEnd()}…` : line;
}

export interface ChatTurn {
  role: "user" | "assistant";
  text: string;
}

const CONTEXT_TURNS = 8;
const TURN_LIMIT = 6_000;
const CONTEXT_LIMIT = 30_000;

/**
 * Instructions for a new chat started from an annotation. Paseo cannot fork a
 * conversation, so the recent turns of the original chat travel here, together
 * with the turn the passage came from when it is older than those.
 */
export function buildNewChatSystemPrompt(turns: readonly ChatTurn[], anchorText: string): string {
  const needle = squash(anchorText).slice(0, 80);
  const sourceIndex =
    needle.length >= 8 ? turns.findLastIndex((turn) => squash(turn.text).includes(needle)) : -1;
  const recent = turns.slice(-CONTEXT_TURNS);
  const source = sourceIndex >= 0 ? turns[sourceIndex] : undefined;
  const picked = source && !recent.includes(source) ? [source, ...recent] : recent;

  let budget = CONTEXT_LIMIT;
  const rendered: string[] = [];
  for (const turn of [...picked].reverse()) {
    const text = clip(turn.text, TURN_LIMIT);
    if (text.length > budget) break;
    budget -= text.length;
    rendered.unshift(`<${turn.role}>\n${text}\n</${turn.role}>`);
  }

  return [
    "This chat was started from another conversation in the same workspace.",
    "The user annotated a passage from that conversation and asks about it here.",
    "The quoted passage and the user's question arrive in their first message.",
    "",
    "Recent turns of the original conversation, oldest first:",
    "<original_conversation>",
    rendered.join("\n\n"),
    "</original_conversation>",
  ].join("\n");
}

function normalize(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/^\n+|\n+$/g, "");
}

function clip(text: string, limit: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= limit) return trimmed;
  const head = Math.floor(limit * 0.6);
  return `${trimmed.slice(0, head)}\n[…]\n${trimmed.slice(-(limit - head))}`;
}
