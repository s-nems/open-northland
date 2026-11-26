import {
  button,
  element,
  setAttribute,
  setColourVar,
  setHidden,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridPlace, gridWalk, keyboardFocusWithin } from '../../shell/keys.js';
import { createSearchField } from '../../shell/search-field.js';
import { groundName } from './options.js';

type GroupId = keyof EditorMessages['terrain']['palette']['groups'];

/** The palette's groups and the materials of each, in the order UI.md "Teren" lists them. A ground of
 *  the content that no group names shows under `other`. Editor design values. */
const GROUND_GROUPS: readonly { readonly id: GroupId; readonly materials: readonly string[] }[] = [
  { id: 'land', materials: ['meadow green', 'meadow dark', 'meadow MegaDark'] },
  {
    id: 'sand',
    materials: [
      'desertBrown 3x3',
      'desertBrown a',
      'desertBrown b',
      'desertBrown c',
      'desertBrown d',
      'mud 2x2',
      'ice 2x2',
      'snow buildable 2x2',
    ],
  },
  { id: 'beach', materials: ['sand 2x2', 'sandNosound 2x2'] },
  {
    id: 'stone',
    materials: ['desertStone 3x3', 'desertStone oracle', 'desertStone underworld', 'plaster 1x1'],
  },
  { id: 'rock', materials: ['mountain 3x3', 'snow 2x2'] },
  { id: 'swamp', materials: ['swamp 1x1', 'lava 1x1'] },
  { id: 'void', materials: ['misc'] },
];
const OTHER_GROUP: GroupId = 'other';

/** The swatches a row of a group holds, and the grounds „Ostatnie” keeps. Editor design values. */
const GROUP_COLUMNS = 5;
export const RECENT_GROUNDS = 6;

/** `grounds` by the palette's groups, each group's in its listed order; a group without one is left out. */
export function groupedGrounds(
  grounds: readonly string[],
): readonly { readonly id: GroupId; readonly materials: readonly string[] }[] {
  const offered = new Set(grounds);
  const grouped = new Set(GROUND_GROUPS.flatMap((group) => group.materials));
  const groups = GROUND_GROUPS.map(({ id, materials }) => ({
    id,
    materials: materials.filter((material) => offered.has(material)),
  }));
  const other = grounds.filter((material) => !grouped.has(material));
  return [...groups, { id: OTHER_GROUP, materials: other }].filter((group) => group.materials.length > 0);
}

/** `recent` with `ground` put first, the oldest dropped past {@link RECENT_GROUNDS}. */
export function withRecent(recent: readonly string[], ground: string): readonly string[] {
  return [ground, ...recent.filter((other) => other !== ground)].slice(0, RECENT_GROUNDS);
}

export interface GroundPalette {
  readonly element: HTMLElement;
  /** Light the swatches of `chosen` and list `recent` under „Ostatnie”. */
  show(chosen: string, recent: readonly string[]): void;
  /** Each ground's colour, as the map's pages give it. */
  setColours(colours: ReadonlyMap<string, number>): void;
}

/**
 * The palette of „Podłoże” (UI.md "Teren"): a search by the ground's name and its material, the
 * grounds painted with last, and every ground the content offers by groups. One tab stop walked with
 * the arrows; a ground's material name is in its tooltip.
 */
export function createGroundPalette(
  words: EditorMessages['terrain'],
  grounds: readonly string[],
  onPick: (ground: string) => void,
): GroundPalette {
  const own = words.palette;
  const root = element('div', 'editor-palette');
  const search = createSearchField(own.search, 'editor-palette__search', () => filter());
  const recentLine = element('div', 'editor-palette__recent');
  const recentLabel = element('h4', 'editor-terrain__label');
  write(recentLabel, own.recent);
  const recentRow = element('div', 'editor-palette__recent-row');
  const recentEmpty = element('p', 'editor-note');
  write(recentEmpty, own.recentEmpty);
  recentLine.append(recentLabel, recentRow, recentEmpty);
  const list = element('div', 'editor-palette__groups');
  const noMatch = element('p', 'editor-note');
  noMatch.hidden = true;

  let colours: ReadonlyMap<string, number> = new Map();
  let chosen = '';
  const paint = (swatch: HTMLButtonElement): void => {
    const material = swatch.dataset.ground ?? '';
    const colour = colours.get(material);
    if (colour !== undefined) setColourVar(swatch, '--editor-ground', colour);
    setAttribute(swatch, 'aria-pressed', String(material === chosen));
  };
  const swatchOf = (material: string): HTMLButtonElement => {
    const swatch = button('editor-swatch');
    swatch.dataset.ground = material;
    swatch.tabIndex = -1;
    const chip = element('i', 'editor-swatch__chip');
    const name = element('span', '');
    const ground = groundName(words, material);
    write(name, ground);
    setTip(swatch, formatMessage(own.swatchTip, { ground, material }));
    swatch.append(chip, name);
    swatch.addEventListener('click', () => onPick(material));
    paint(swatch);
    return swatch;
  };
  const groups = groupedGrounds(grounds).map(({ id, materials }) => {
    const section = element('section', 'editor-palette__group');
    const title = element('h4', 'editor-terrain__label');
    write(title, own.groups[id]);
    const swatches = element('div', 'editor-palette__swatches');
    const tiles = materials.map(swatchOf);
    swatches.append(...tiles);
    section.append(title, swatches);
    list.append(section);
    return { section, tiles };
  });
  root.append(search.element, recentLine, list, noMatch);

  const matches = (material: string, query: string): boolean =>
    groundName(words, material).toLowerCase().includes(query) || material.toLowerCase().includes(query);
  const filter = (): void => {
    const query = search.input.value.trim().toLowerCase();
    let shown = 0;
    for (const { section, tiles } of groups) {
      let inGroup = 0;
      for (const tile of tiles) {
        const hit = matches(tile.dataset.ground ?? '', query);
        setHidden(tile, !hit);
        if (hit) inGroup++;
      }
      setHidden(section, inGroup === 0);
      shown += inGroup;
    }
    write(noMatch, formatMessage(own.noMatch, { query: search.input.value.trim() }));
    setHidden(noMatch, shown > 0);
    enter();
  };

  /** The swatches that show, by the lines they stand in. */
  const lines = (): HTMLButtonElement[][] => {
    const all: HTMLButtonElement[][] = [];
    const recent = [...recentRow.querySelectorAll<HTMLButtonElement>('.editor-swatch')];
    if (recent.length > 0) all.push(recent);
    for (const { tiles } of groups) {
      const visible = tiles.filter((tile) => !tile.hidden);
      for (let from = 0; from < visible.length; from += GROUP_COLUMNS)
        all.push(visible.slice(from, from + GROUP_COLUMNS));
    }
    return all;
  };
  /** The keyboard enters the palette at the chosen ground, else at its first swatch. */
  const enter = (): void => {
    if (root.contains(document.activeElement) && document.activeElement !== search.input) return;
    const all = lines().flat();
    const door = all.find((tile) => tile.dataset.ground === chosen) ?? all[0];
    for (const tile of root.querySelectorAll<HTMLButtonElement>('.editor-swatch'))
      tile.tabIndex = tile === door ? 0 : -1;
  };
  // A swatch the mouse focused leaves the arrows to the map (UI.md "Keyboard").
  const keyboardFocused = keyboardFocusWithin(root);
  root.addEventListener('keydown', (event) => {
    const focused = event.target;
    if (!(focused instanceof HTMLButtonElement) || !keyboardFocused(event)) return;
    const all = lines();
    let at: GridPlace | null = null;
    for (const [line, tiles] of all.entries()) {
      const column = tiles.indexOf(focused);
      if (column >= 0) at = { line, column };
    }
    if (at === null) return;
    const next = gridWalk(
      event,
      at,
      all.map((tiles) => tiles.length),
    );
    const tile = next === null ? undefined : all[next.line]?.[next.column];
    if (tile === undefined) return;
    event.preventDefault();
    focused.tabIndex = -1;
    tile.tabIndex = 0;
    tile.focus();
  });

  return {
    element: root,
    show(next, recent) {
      chosen = next;
      // A recent ground under the keyboard keeps it: its swatch is made again.
      const held =
        document.activeElement instanceof HTMLElement && recentRow.contains(document.activeElement)
          ? document.activeElement.dataset.ground
          : undefined;
      recentRow.replaceChildren(...recent.map(swatchOf));
      setHidden(recentEmpty, recent.length > 0);
      for (const { tiles } of groups) for (const tile of tiles) paint(tile);
      enter();
      if (held !== undefined)
        recentRow.querySelector<HTMLButtonElement>(`[data-ground="${CSS.escape(held)}"]`)?.focus();
    },
    setColours(next) {
      colours = next;
      for (const tile of root.querySelectorAll<HTMLButtonElement>('.editor-swatch')) paint(tile);
    },
  };
}
