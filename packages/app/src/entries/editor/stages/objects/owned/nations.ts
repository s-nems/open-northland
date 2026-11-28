import { button, element, setAttribute, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { type GridLines, rovingGrid } from '../../../shell/grid.js';
import type { NamedSlug } from '../../players/choices.js';

/** The words of the nation switch: its caption and a button's tooltip naming the people. */
export interface NationWords {
  readonly caption: string;
  readonly tip: string;
}

/** The people whose buildings, people and vehicles „Postaw” lists and places. */
export interface NationSwitch {
  readonly element: HTMLElement;
  /** The people the switch stands on. */
  nation(): string;
  /** The chosen owner is of people `tribe`: the switch moves to it unless the author picked another by
   *  hand on this visit. */
  follow(tribe: string | undefined): void;
  /** The author picked people `tribe`, which the owner no longer moves on this visit. */
  pick(tribe: string): void;
  /** The stage opened again: the owner moves the switch again. */
  newVisit(): void;
}

/**
 * One button per people of the content, by the game's name and with its emblem where the art has one;
 * a toolbar the arrows walk. It starts on `initial`, else the first people, and `changed` hears every move.
 */
export function createNationSwitch(
  words: NationWords,
  nations: readonly NamedSlug[],
  emblem: (tribe: string) => HTMLElement | null,
  initial: string | undefined,
  changed: () => void,
): NationSwitch {
  const root = element('div', 'editor-objects__nations');
  const caption = element('span', 'editor-objects__caption');
  write(caption, words.caption);
  const row = element('div', 'editor-objects__nation-row');
  row.setAttribute('role', 'toolbar');
  row.setAttribute('aria-label', words.caption);
  // The emblems keep the row to one line; the chosen people's name stands beside them.
  const chosen = element('span', 'editor-objects__nation-name');
  let nation = nations.find((each) => each.slug === initial)?.slug ?? nations[0]?.slug ?? '';
  let picked = false;
  const buttons = nations.map(({ slug, name }) => {
    const control = button('on-button editor-objects__nation');
    const mark = emblem(slug);
    if (mark === null) write(control, name);
    else control.append(mark);
    control.setAttribute('aria-label', name);
    setTip(control, formatMessage(words.tip, { nation: name }));
    control.addEventListener('click', () => switcher.pick(slug));
    return { slug, control };
  });
  row.append(...buttons.map(({ control }) => control));
  root.append(caption, row, chosen);
  const roving = rovingGrid(row, (): GridLines => [buttons.map(({ control }) => control)]);
  const move = (next: string): void => {
    if (next === nation || !nations.some((each) => each.slug === next)) return;
    nation = next;
    draw();
    changed();
  };
  const draw = (): void => {
    for (const { slug, control } of buttons) setAttribute(control, 'aria-pressed', String(slug === nation));
    write(chosen, nations.find((each) => each.slug === nation)?.name ?? '');
    roving.rest();
  };
  const switcher: NationSwitch = {
    element: root,
    nation: () => nation,
    follow(tribe) {
      if (!picked && tribe !== undefined) move(tribe);
    },
    pick(tribe) {
      picked = true;
      move(tribe);
    },
    newVisit() {
      picked = false;
    },
  };
  draw();
  return switcher;
}
