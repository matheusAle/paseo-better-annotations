/*
 * Passages in a file's Source view. The view is a CodeMirror editor that
 * renders only the lines near the viewport, so positions come from the
 * editor, not the DOM: a selection becomes exact source text and line
 * numbers, and an annotation is found again by its text near the lines it was
 * made on, then painted only while those lines are rendered.
 */

import type { Annotation, FileTarget } from "../../shared/annotations";
import { nearestOccurrence } from "../format";
import { web, type CodeView, type DomRange } from "./dom";

/** How many lines around the saved ones are searched before the whole file. */
const SEARCH_MARGIN_LINES = 200;

/** The selected source text and the lines it spans, or null when it is not in the document. */
export function readCodeSelection(
  view: CodeView,
  range: DomRange,
): { quote: string; lines: NonNullable<FileTarget["lines"]> } | null {
  let from: number;
  let to: number;
  try {
    from = view.posAtDOM(range.startContainer, range.startOffset);
    to = view.posAtDOM(range.endContainer, range.endOffset);
  } catch {
    // An end outside the document, such as in the line-number gutter.
    return null;
  }
  if (to <= from) return null;
  const quote = view.state.sliceDoc(from, to);
  if (!quote.trim()) return null;
  const { doc } = view.state;
  // A selection that ends at the start of a line does not take that line.
  const last = quote.endsWith("\n") ? to - 1 : to;
  return { quote, lines: { start: doc.lineAt(from).number, end: doc.lineAt(last).number } };
}

/** A range over the annotation's passage while it is rendered, or null. */
export function locateInCode(view: CodeView, annotation: Annotation): DomRange | null {
  const needle = annotation.quote;
  const { doc } = view.state;
  const lines = annotation.file?.lines;
  let from = -1;
  if (lines && lines.start <= doc.lines) {
    const windowFrom = doc.line(Math.max(1, lines.start - SEARCH_MARGIN_LINES)).from;
    const windowTo = doc.line(Math.min(doc.lines, lines.end + SEARCH_MARGIN_LINES)).to;
    const near = doc.line(lines.start).from;
    const at = nearestOccurrence(view.state.sliceDoc(windowFrom, windowTo), needle, near - windowFrom);
    if (at >= 0) from = windowFrom + at;
  }
  if (from < 0) from = nearestOccurrence(view.state.sliceDoc(), needle, 0);
  if (from < 0) return null;
  const to = from + needle.length;
  if (from < view.viewport.from || to > view.viewport.to) return null;
  const start = view.domAtPos(from);
  const end = view.domAtPos(to);
  const range = web.document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range;
}

/** Changes with the document and the rendered lines, so a cached miss expires. */
export function codeSignature(view: CodeView, path: string): string {
  return `${path}:${view.state.doc.length}:${view.viewport.from}-${view.viewport.to}`;
}
