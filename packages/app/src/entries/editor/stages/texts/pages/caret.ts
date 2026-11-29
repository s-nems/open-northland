/** The caret of a plain-text editable, counted in characters of its text. */
export interface Caret {
  readonly start: number;
  readonly end: number;
}

/** The caret stands on a field's first or last line while it is nearer to that edge than this many
 *  of its own heights, which clears a field's padding; an editor design value. */
const LINE_REACH = 0.9;

/** The text node of `field` and the offset in it that stand at character `at` of its text. */
function pointAt(field: HTMLElement, at: number): { readonly node: Node; readonly offset: number } {
  let left = at;
  const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
  let last: Node | null = null;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (left <= length) return { node, offset: left };
    left -= length;
    last = node;
  }
  return last === null ? { node: field, offset: 0 } : { node: last, offset: last.textContent?.length ?? 0 };
}

/** How many characters of `field`'s text stand before `offset` of `node`. */
function charsBefore(field: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(field);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** Where the caret or the selection stands in `field`; null while it stands elsewhere. */
export function caretOf(field: HTMLElement): Caret | null {
  const selection = field.ownerDocument.getSelection();
  if (selection === null || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!field.contains(range.startContainer) || !field.contains(range.endContainer)) return null;
  return {
    start: charsBefore(field, range.startContainer, range.startOffset),
    end: charsBefore(field, range.endContainer, range.endOffset),
  };
}

/** Put the keyboard in `field` with the caret at character `at` of its text, or at its end. */
export function placeCaret(field: HTMLElement, at: number | 'end'): void {
  field.focus({ preventScroll: true });
  const length = field.textContent?.length ?? 0;
  const point = pointAt(field, at === 'end' ? length : Math.min(Math.max(at, 0), length));
  const selection = field.ownerDocument.getSelection();
  if (selection === null) return;
  const range = document.createRange();
  range.setStart(point.node, point.offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Whether the caret of `field` stands on its first line, its last, both or neither. A browser that
 *  measures no caret answers both, so an arrow always leaves the field. */
export function caretLines(field: HTMLElement): { readonly first: boolean; readonly last: boolean } {
  const selection = field.ownerDocument.getSelection();
  const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  const rects = range === null || typeof range.getClientRects !== 'function' ? null : range.getClientRects();
  const caret =
    rects?.[0] ??
    (range !== null && typeof range.getBoundingClientRect === 'function'
      ? range.getBoundingClientRect()
      : null);
  const box = field.getBoundingClientRect();
  if (caret === null || caret.height === 0 || box.height === 0) return { first: true, last: true };
  const reach = caret.height * LINE_REACH;
  return { first: caret.top - box.top < reach, last: box.bottom - caret.bottom < reach };
}

/** Write `text` over the selection of `field`, the caret after it, as typing would. */
export function typeOver(field: HTMLElement, text: string): void {
  const caret = caretOf(field) ?? {
    start: field.textContent?.length ?? 0,
    end: field.textContent?.length ?? 0,
  };
  const held = field.textContent ?? '';
  field.textContent = `${held.slice(0, caret.start)}${text}${held.slice(caret.end)}`;
  placeCaret(field, caret.start + text.length);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
