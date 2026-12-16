import type { ConversionNotes } from '@open-northland/editor/check';
import type { ImportedMap } from '../library/protocol.js';

/** What the editor says of a map converted from the original format when it first opens it. */
export interface ConvertedNote {
  readonly map: ImportedMap;
  readonly notes: ConversionNotes;
  /** Whether the author picked a lone `map.dat`, which gives the terrain alone. */
  readonly lone: boolean;
}

/** The notes of the maps converted in this page and not opened since, by map id. The page keeps them
 *  across the entry swap from the first screen or „Moje mapy” to the editor on the map. */
const waiting = new Map<string, ConvertedNote>();

/** Keeps `note` for the editor's next opening of its map in this page. */
export function keepConvertedNote(note: ConvertedNote): void {
  waiting.set(note.map.mapId, note);
}

/** The note kept for map `mapId`, once: a later opening finds none. */
export function takeConvertedNote(mapId: string): ConvertedNote | null {
  const note = waiting.get(mapId) ?? null;
  waiting.delete(mapId);
  return note;
}
