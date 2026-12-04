import type { RuleId } from '@open-northland/map-format';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { Rect } from '../../../../../hud/geometry.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { LEFT_BUTTON } from '../../../../controls/pointer-buttons.js';

export interface CardToolsDeps {
  readonly words: EditorMessages['rules']['flow'];
  /** „Potem…” pressed on rule `id`'s card. */
  readonly follow: (id: RuleId) => void;
  /** A press on rule `id`'s link handle, which starts drawing a link. */
  readonly link: (id: RuleId, event: PointerEvent) => void;
}

/** The controls over one card or row: a handle on its right edge that draws a link, and „Potem…”
 *  beside it. They stand over a card, never in it: a card is a button. */
export interface CardTools {
  readonly element: HTMLElement;
  /** The rule whose card the tools holding `node` stand over. */
  ruleAt(node: Element): RuleId | undefined;
  /** Stand over rule `id`'s card at `rect` of the grid, or hide for null. */
  show(id: RuleId | null, rect: Rect | null): void;
}

export function createCardTools(deps: CardToolsDeps): CardTools {
  const { words } = deps;
  const root = element('div', 'editor-flow__card-tools');
  root.hidden = true;
  const handle = element('span', 'editor-flow__link-handle');
  handle.setAttribute('aria-hidden', 'true');
  setTip(handle, words.linkTip);
  const follow = button('editor-flow__follow');
  write(follow, words.follow);
  setTip(follow, words.followTip);
  root.append(handle, follow);
  let shown: RuleId | null = null;

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== LEFT_BUTTON || shown === null) return;
    event.preventDefault();
    deps.link(shown, event);
  });
  follow.addEventListener('click', () => {
    if (shown !== null) deps.follow(shown);
  });
  // A press on the tools is never a press on the card under them.
  for (const type of ['click', 'dblclick', 'pointerdown'] as const)
    root.addEventListener(type, (event) => event.stopPropagation());

  return {
    element: root,
    ruleAt: (node) => (shown !== null && root.contains(node) ? shown : undefined),
    show(id, rect) {
      shown = rect === null ? null : id;
      root.hidden = shown === null;
      if (rect === null) return;
      root.style.left = `${rect.x}px`;
      root.style.top = `${rect.y}px`;
      root.style.width = `${rect.w}px`;
      root.style.height = `${rect.h}px`;
    },
  };
}
