import type { FlowLinkKind } from '@open-northland/editor/rules';
import { element } from '@open-northland/ui/parts/dom';

/** A rule's link to a plan row draws in a kind of its own. */
export type ArrowKind = FlowLinkKind | 'plan';

/** The dash of each kind's line as its arrow's in `flow.css`, scaled to the glyph. */
const DASH: Readonly<Record<ArrowKind, string>> = {
  on: '',
  runs: '',
  off: '',
  shown: '',
  waits: '3 2',
  tribute: '0.5 2.5',
  plan: '0.5 2',
};

/** The heads that are no plain filled triangle. */
const HEADS: Partial<Readonly<Record<ArrowKind, string>>> = {
  off: '<path d="M14.5 1v8" />',
  runs: '<path class="on-fill" d="M7 1.5 11.5 5 7 8.5zM11 1.5 15.5 5 11 8.5z" />',
};

/** A short arrow of `kind` in its line and head, so kinds differ without their colours: a bar ends a
 *  switch-off, a double head runs a rule's actions, a ring marks a link shown as an objective. Coloured
 *  by the kind through `currentColor`. */
export function linkGlyph(kind: ArrowKind): string {
  const dash = DASH[kind] === '' ? '' : ` stroke-dasharray="${DASH[kind]}"`;
  const round = kind === 'tribute' || kind === 'plan' ? ' stroke-linecap="round"' : '';
  const head = HEADS[kind] ?? '<path class="on-fill" d="M11 1.5 15.5 5 11 8.5z" />';
  const ring = kind === 'shown' ? '<circle cx="6" cy="5" r="2.4" />' : '';
  return `<svg aria-hidden="true" class="editor-flow__glyph" viewBox="0 0 16 10"><path d="M1 5h${kind === 'off' ? 13 : 10}"${dash}${round} />${ring}${head}</svg>`;
}

/** A sample of `kind`'s line, as the link menu and the key show it. */
export function linkSwatch(kind: ArrowKind): HTMLElement {
  const swatch = element('i', 'editor-flow__link-swatch', linkGlyph(kind));
  swatch.dataset.kind = kind;
  return swatch;
}
