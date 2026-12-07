import { MapId, type MetaDocument } from '@open-northland/map-format';
import type { EditableMeta, MapContent } from '../model/index.js';
import { type TextEdit, textStep } from './edit.js';
import { TEXT_PARTS } from './records.js';

// The mode of this map (MAP-FORMAT.md `listing.mode`), set on the „Mapa” tab: the map is another map
// played by other rules, and the menu lists it with that map under the mode's name. Its name and line
// are texts of the map like its title (`modeTitle`, `modeDescription` of `mapTexts`).

export type Mode = NonNullable<MetaDocument['listing']['mode']>;

/** The meta document with `mode`, or without one for null. */
export function withMode(meta: EditableMeta, mode: Mode | null): EditableMeta {
  const { mode: _, ...listing } = meta.listing;
  return { ...meta, listing: mode === null ? listing : { ...listing, mode } };
}

function modeEdit(base: EditableMeta, next: EditableMeta, step: 'modeOn' | 'modeOff' | 'modeOf'): TextEdit {
  return {
    step: textStep(step),
    subMap: null,
    swaps: [{ document: 'meta', base, next, parts: TEXT_PARTS }],
    clipped: false,
  };
}

/** Throws for a map this one cannot be a mode of, which the tab never offers: no map id, or itself. */
function assertModeOf(meta: EditableMeta, of: string): void {
  if (!MapId.safeParse(of).success || of === meta.header.map)
    throw new RangeError(`texts: no map ${of} to be a mode of`);
}

/** The map becomes a mode of map `of`, named as it is titled; a mode already set only changes its map,
 *  keeping its name and line. */
export function setModeOf(map: MapContent, of: string): TextEdit {
  const base = map.meta;
  assertModeOf(base, of);
  const mode = base.listing.mode;
  if (mode === undefined) return modeEdit(base, withMode(base, { of, title: { ...base.title } }), 'modeOn');
  return modeEdit(base, mode.of === of ? base : withMode(base, { ...mode, of }), 'modeOf');
}

/** The map is no mode of another map any more; its mode's name and line go with it. */
export function clearMode(map: MapContent): TextEdit {
  const base = map.meta;
  return modeEdit(base, base.listing.mode === undefined ? base : withMode(base, null), 'modeOff');
}
