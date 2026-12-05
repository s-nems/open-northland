import { element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { walkStripWithArrows } from '../../controls/walk.js';
import type { GroundSwatch } from '../../view/ground-swatches.js';
import { paintSwatch } from '../../view/ground-swatches.js';
import { groundSwatch } from './palette.js';

/** The waters in the order „Woda” lists them, the first the one it opens with; a water of the content
 *  this list leaves out follows them. Editor design values. */
const WATER_ORDER: readonly string[] = ['water shallow', 'water 2x2', 'water bright', 'water all'];

/** `waters` in {@link WATER_ORDER}, the ones it leaves out after them in their order. */
export function orderedWaters(waters: readonly string[]): readonly string[] {
  const offered = new Set(waters);
  const listed = WATER_ORDER.filter((water) => offered.has(water));
  return [...listed, ...waters.filter((water) => !WATER_ORDER.includes(water))];
}

export interface WaterKinds {
  readonly element: HTMLElement;
  /** Light the swatch of `chosen`; the keyboard enters at it. */
  show(chosen: string): void;
  /** Each water's swatch, as the map's pages give it. */
  setSwatches(swatches: ReadonlyMap<string, GroundSwatch>): void;
}

/**
 * „Rodzaj wody”: a swatch for each of `waters`, as „Podłoże” shows its grounds, each with a tip of
 * what the game does with it. One tab stop walked with the arrows.
 */
export function createWaterKinds(
  words: EditorMessages['terrain'],
  waters: readonly string[],
  play: (water: string) => string,
  pick: (water: string) => void,
): WaterKinds {
  const root = element('div', 'editor-terrain__section');
  const label = element('h4', 'editor-terrain__label');
  write(label, words.waterKind);
  const strip = element('div', 'editor-palette__swatches');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', words.waterKind);
  const tiles = waters.map((water) => groundSwatch(words, water, play(water), pick));
  strip.append(...tiles);
  root.append(label, strip);
  const sync = walkStripWithArrows(strip);
  let swatches: ReadonlyMap<string, GroundSwatch> = new Map();
  let chosen = '';
  const paint = (): void => {
    for (const tile of tiles) paintSwatch(tile, swatches, chosen);
    sync();
  };
  return {
    element: root,
    show(next) {
      chosen = next;
      paint();
    },
    setSwatches(next) {
      swatches = next;
      paint();
    },
  };
}
