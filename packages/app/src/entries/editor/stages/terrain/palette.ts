import {
  button,
  element,
  setAttribute,
  setColourVar,
  setHidden,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { hasWords, searchWords } from '../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { type GridPlace, gridWalk, keyboardFocusWithin } from '../../shell/keys.js';
import { createSearchField } from '../../shell/search-field.js';
import type { GroundSwatch } from '../../view/ground-swatches.js';
import { groundName } from './options.js';

type GroupId = keyof EditorMessages['terrain']['palette']['groups'];

/** The palette's groups and the materials of each, in the order the palette lists them. A ground of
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
      'sand',
    ],
  },
  { id: 'beach', materials: ['sand 2x2', 'sandNosound 2x2'] },
  {
    id: 'stone',
    materials: ['desertStone 3x3', 'desertStone oracle', 'desertStone underworld', 'plaster 1x1'],
  },
  { id: 'rock', materials: ['mountain 3x3', 'mountain all', 'snow 2x2'] },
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

/** A ground's swatch: a piece of its texture over its colour once `paintSwatch` has it, its name, and
 *  a tip that says what the game does with it, `play`. */
export function groundSwatch(
  words: EditorMessages['terrain'],
  material: string,
  play: string,
  pick: (ground: string) => void,
): HTMLButtonElement {
  const swatch = button('editor-swatch');
  swatch.dataset.ground = material;
  swatch.tabIndex = -1;
  const chip = element('i', 'editor-swatch__chip');
  const name = element('span', '');
  const ground = groundName(words, material);
  write(name, ground);
  setTip(swatch, formatMessage(words.palette.swatchTip, { ground, material, play }));
  swatch.append(chip, name);
  swatch.addEventListener('click', () => pick(material));
  return swatch;
}

/** Shows `tile`'s ground as `swatches` give it, pressed when it is `chosen`. */
export function paintSwatch(
  tile: HTMLButtonElement,
  swatches: ReadonlyMap<string, GroundSwatch>,
  chosen: string,
): void {
  const material = tile.dataset.ground ?? '';
  const swatch = swatches.get(material);
  const chip = tile.firstElementChild;
  if (swatch !== undefined && chip instanceof HTMLElement) {
    if (swatch.colour !== undefined) setColourVar(chip, '--editor-ground', swatch.colour);
    chip.style.backgroundImage = `url("${swatch.page}")`;
    chip.style.backgroundPosition = `${-swatch.x}px ${-swatch.y}px`;
  }
  setAttribute(tile, 'aria-pressed', String(material === chosen));
}

/** `recent` with `ground` put first, the oldest dropped past {@link RECENT_GROUNDS}. */
export function withRecent(recent: readonly string[], ground: string): readonly string[] {
  return [ground, ...recent.filter((other) => other !== ground)].slice(0, RECENT_GROUNDS);
}

export interface GroundPalette {
  readonly element: HTMLElement;
  /** Light the swatches of `chosen` and list `recent` under „Ostatnie”. */
  show(chosen: string, recent: readonly string[]): void;
  /** Each ground's swatch, as the map's pages give it. */
  setSwatches(swatches: ReadonlyMap<string, GroundSwatch>): void;
}

export interface GroundPaletteEvents {
  readonly pick: (ground: string) => void;
  /** What the game does with a ground, in words. */
  readonly play: (ground: string) => string;
  /** The waters „Woda” paints and the way to that tool, which a search that finds no ground but
   *  names water offers; null for content without water. */
  readonly waterTool: { readonly names: readonly string[]; readonly open: () => void } | null;
  /** Esc left the empty search field: the keyboard goes where the stage says. */
  readonly leave: () => void;
}

/**
 * The palette of „Podłoże”: a search by the ground's name and its material that folds
 * case and diacritics, the grounds painted with last, and every ground the content offers in groups
 * that fold, each with its count. One tab stop walked with the arrows; a ground's material name is in
 * its tooltip.
 */
export function createGroundPalette(
  words: EditorMessages['terrain'],
  grounds: readonly string[],
  events: GroundPaletteEvents,
): GroundPalette {
  const own = words.palette;
  const root = element('div', 'editor-palette');
  // No tooltip: it would cover the grounds under the field.
  const search = createSearchField({ ...own.search, tip: '' }, 'editor-palette__search', () => filter());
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
  const toWater = element('p', 'editor-note editor-palette__water');
  const toWaterText = element('span', '');
  write(toWaterText, own.waterTool);
  const toWaterButton = button('on-button');
  write(toWaterButton, words.tools.water.name);
  toWaterButton.addEventListener('click', () => events.waterTool?.open());
  toWater.append(toWaterText, toWaterButton);
  toWater.hidden = true;

  let swatches: ReadonlyMap<string, GroundSwatch> = new Map();
  let chosen = '';
  const paint = (tile: HTMLButtonElement): void => paintSwatch(tile, swatches, chosen);
  const swatchOf = (material: string): HTMLButtonElement => {
    const swatch = groundSwatch(words, material, events.play(material), events.pick);
    paint(swatch);
    return swatch;
  };
  const groups = groupedGrounds(grounds).map(({ id, materials }) => {
    const section = element('details', 'editor-palette__group');
    section.open = true;
    const title = element('summary', 'editor-terrain__label');
    const name = element('span', '');
    write(name, own.groups[id]);
    const count = element('small', '');
    write(count, String(materials.length));
    title.append(name, count);
    const tiles = materials.map(swatchOf);
    const holder = element('div', 'editor-palette__swatches');
    holder.append(...tiles);
    section.append(title, holder);
    // A folded group hands the swatch that held the keyboard's way in to another.
    section.addEventListener('toggle', () => enter());
    list.append(section);
    return { section, tiles };
  });
  root.append(search.element, recentLine, list, noMatch, toWater);

  const filter = (): void => {
    const sought = searchWords(search.input.value);
    const found = (material: string): boolean =>
      hasWords(`${groundName(words, material)}\n${material}`, sought);
    let shown = 0;
    for (const { section, tiles } of groups) {
      let inGroup = 0;
      for (const tile of tiles) {
        const hit = found(tile.dataset.ground ?? '');
        setHidden(tile, !hit);
        if (hit) inGroup++;
      }
      setHidden(section, inGroup === 0);
      // A search opens the groups that hold what it found.
      if (sought.length > 0 && inGroup > 0) section.open = true;
      shown += inGroup;
    }
    const water =
      shown === 0 &&
      events.waterTool !== null &&
      (hasWords(words.tools.water.name, sought) || events.waterTool.names.some(found));
    write(noMatch, formatMessage(own.noMatch, { query: search.input.value.trim() }));
    setHidden(noMatch, shown > 0 || water);
    setHidden(toWater, !water);
    enter();
  };
  // Esc leaves an empty search field for the stage's tools, never for the page.
  root.addEventListener(
    'keydown',
    (event) => {
      if (event.target !== search.input || event.key !== 'Escape' || search.input.value !== '') return;
      event.preventDefault();
      events.leave();
    },
    true,
  );

  /** The swatches that show, by the lines they stand in. */
  const lines = (): HTMLButtonElement[][] => {
    const all: HTMLButtonElement[][] = [];
    const recent = [...recentRow.querySelectorAll<HTMLButtonElement>('.editor-swatch')];
    if (recent.length > 0) all.push(recent);
    for (const { section, tiles } of groups) {
      if (section.hidden || !section.open) continue;
      const visible = tiles.filter((tile) => !tile.hidden);
      for (let from = 0; from < visible.length; from += GROUP_COLUMNS)
        all.push(visible.slice(from, from + GROUP_COLUMNS));
    }
    return all;
  };
  /** The keyboard enters the palette at the chosen ground, else at its first swatch. */
  const enter = (): void => {
    const held = document.activeElement;
    if (held instanceof HTMLElement && held.classList.contains('editor-swatch') && root.contains(held))
      return;
    const all = lines().flat();
    const door = all.find((tile) => tile.dataset.ground === chosen) ?? all[0];
    for (const tile of root.querySelectorAll<HTMLButtonElement>('.editor-swatch'))
      tile.tabIndex = tile === door ? 0 : -1;
  };
  // A swatch the mouse focused leaves the arrows to the map.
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
    setSwatches(next) {
      swatches = next;
      for (const tile of root.querySelectorAll<HTMLButtonElement>('.editor-swatch')) paint(tile);
    },
  };
}
