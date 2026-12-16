import type { FlowLink } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { type CardFacts, type CardSource, flowCardView, linksOfStub } from './card.js';

/** How a mounted card is marked: open, lit by a hover, dimmed by the search or the place, the match
 *  stepped to, or flashed after an edit; a stub lit with its links. */
export interface CardMarks {
  readonly open: () => RuleId | null;
  readonly lit: (id: RuleId) => boolean;
  readonly litLink: (link: FlowLink) => boolean;
  readonly dim: (id: RuleId) => boolean;
  readonly found: () => RuleId | null;
  /** The ms since rule `id`'s card began to flash, null while it does not. */
  readonly flashing: (id: RuleId) => number | null;
}

/** The rule cards of a flow view in the DOM: built once for the flow, documents and level shown, kept
 *  while scrolled away, mounted only while in view. */
export interface CardLayer {
  /** Mount the cards of `wanted` and take away the rest, building those `facts` gives. */
  mount(wanted: ReadonlySet<RuleId>, facts: (id: RuleId) => CardFacts | null): void;
  /** The rule whose card holds `node`. */
  ruleAt(node: Element): RuleId | undefined;
  mounted(id: RuleId): HTMLButtonElement | undefined;
  /** Mark again the mounted cards of `ids`, or every mounted card without them. */
  dress(ids?: readonly (RuleId | null)[]): void;
  /** Forget every card built, which the next `mount` builds anew. */
  forget(): void;
}

/** Take `node` off the board; the keyboard it held goes to `home`, the scrolled view, so the window
 *  keeps hearing its keys. */
export function takeOff(node: Element, home: HTMLElement): void {
  if (node.contains(document.activeElement)) home.focus({ preventScroll: true });
  node.remove();
}

/** The cards of `source` on `canvas`, marked as `marks` say; `home` takes the keyboard of a card taken
 *  away. */
export function createCardLayer(
  source: CardSource,
  canvas: HTMLElement,
  home: HTMLElement,
  marks: CardMarks,
): CardLayer {
  const built = new Map<RuleId, HTMLButtonElement>();
  const mounted = new Map<RuleId, HTMLButtonElement>();
  const ruleOf = new WeakMap<Element, RuleId>();
  const dress = (id: RuleId, node: HTMLElement): void => {
    if (id === marks.open()) node.setAttribute('aria-current', 'true');
    else node.removeAttribute('aria-current');
    node.classList.toggle('is-lit', marks.lit(id));
    node.classList.toggle('is-dim', marks.dim(id));
    node.classList.toggle('is-found', id === marks.found());
    for (const stub of node.querySelectorAll('[data-stub]'))
      stub.classList.toggle('is-lit', linksOfStub(stub).some(marks.litLink));
    // A card built again mid-flash goes on from where the flash stood.
    const flashing = marks.flashing(id);
    node.classList.toggle('is-flashed', flashing !== null);
    node.style.animationDelay = flashing === null ? '' : `${-flashing}ms`;
  };
  return {
    mount(wanted, facts) {
      for (const [id, node] of mounted)
        if (!wanted.has(id)) {
          takeOff(node, home);
          mounted.delete(id);
        }
      for (const id of wanted) {
        if (mounted.has(id)) continue;
        let node = built.get(id);
        if (node === undefined) {
          const read = facts(id);
          if (read === null) continue;
          node = flowCardView(source, read);
          built.set(id, node);
          ruleOf.set(node, id);
        }
        dress(id, node);
        canvas.append(node);
        mounted.set(id, node);
      }
    },
    ruleAt(node) {
      const card = node.closest('.editor-flow__card');
      return card === null ? undefined : ruleOf.get(card);
    },
    mounted: (id) => mounted.get(id),
    dress(ids) {
      if (ids === undefined) for (const [id, node] of mounted) dress(id, node);
      else
        for (const id of ids) {
          const node = id === null ? undefined : mounted.get(id);
          if (id !== null && node !== undefined) dress(id, node);
        }
    },
    forget() {
      built.clear();
      for (const node of mounted.values()) takeOff(node, home);
      mounted.clear();
    },
  };
}
