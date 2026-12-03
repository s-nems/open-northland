import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridLines, rovingGrid } from '../../../controls/grid.js';
import type { NamedSlug } from '../../../units/choices.js';

/** The words of the nation switch: its caption, a people button's tooltip naming the people, and the
 *  button of the owner's own people with its tooltip and the name it gives the people it stands on. */
export interface NationWords {
  readonly caption: string;
  readonly tip: string;
  readonly own: string;
  readonly ownTip: string;
  /** `{nation}`: the owner's people while the switch stands on it. */
  readonly ownNamed: string;
  /** The own button's tooltip while the owner's people is no people the switch lists. */
  readonly ownNone: string;
}

/** The people whose buildings, people and vehicles „Postaw” lists and places. */
export interface NationSwitch {
  readonly element: HTMLElement;
  /** The people the switch stands on, the owner's while it stands on the owner's own people. */
  nation(): string;
  /** Whether it stands on the owner's own people, whom a unit placed for the owner names by no tribe. */
  ownPeople(): boolean;
  /** The chosen owner is of people `tribe`: the switch moves to it while it stands on the owner's own
   *  people. */
  follow(tribe: string | undefined): void;
  /** The author picked people `tribe`, which the owner no longer moves. */
  pick(tribe: string): void;
  /** The author picked the owner's own people, which the switch follows from now on. */
  pickOwn(): void;
}

/**
 * „Lud gracza”, the owner's own people, then one button per people of the content, by the game's name
 * and with its emblem where the art has one; a toolbar the arrows walk. It starts on the owner's people
 * `initial`, else on the first people, and `changed` hears every move. While the owner's people is none it
 * lists, as a monster people is, the owner's own people is no choice.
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
  const listed = (tribe: string | undefined): tribe is string => nations.some((each) => each.slug === tribe);
  let owner = initial;
  let nation = listed(initial) ? initial : (nations[0]?.slug ?? '');
  /** Whether the author wants the owner's own people, which holds only while the owner's is listed. */
  let wantsOwn = true;
  const own = (): boolean => wantsOwn && listed(owner);
  const ownButton = button('on-button editor-objects__nation editor-objects__nation--own');
  write(ownButton, words.own);
  ownButton.addEventListener('click', () => switcher.pickOwn());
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
  row.append(ownButton, ...buttons.map(({ control }) => control));
  root.append(caption, row, chosen);
  const roving = rovingGrid(row, (): GridLines => [[ownButton, ...buttons.map(({ control }) => control)]]);
  const move = (next: string): void => {
    if (next === nation || !listed(next)) return;
    nation = next;
    changed();
  };
  const draw = (): void => {
    const name = nations.find((each) => each.slug === nation)?.name ?? '';
    setAttribute(ownButton, 'aria-pressed', String(own()));
    ownButton.disabled = !listed(owner);
    setTip(ownButton, listed(owner) ? words.ownTip : words.ownNone);
    for (const { slug, control } of buttons)
      setAttribute(control, 'aria-pressed', String(!own() && slug === nation));
    write(chosen, own() ? formatMessage(words.ownNamed, { nation: name }) : name);
    roving.rest();
  };
  const switcher: NationSwitch = {
    element: root,
    nation: () => nation,
    ownPeople: own,
    follow(tribe) {
      owner = tribe;
      // An owner of no people the switch lists leaves the people shown, which its units then name.
      if (own() && listed(tribe)) move(tribe);
      draw();
    },
    pick(tribe) {
      wantsOwn = false;
      move(tribe);
      draw();
    },
    pickOwn() {
      wantsOwn = true;
      if (listed(owner)) move(owner);
      draw();
    },
  };
  draw();
  return switcher;
}
