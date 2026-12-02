import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { MapNames } from '../../../reading/names.js';

/** Seats `seats` in running text: „gracz 1 (czerwony), gracz 2 (żółty)”. */
export function computerSeats(
  seats: readonly number[],
  names: MapNames,
  words: EditorMessages['rules'],
): string {
  return seats.map((seat) => names.seatText(seat)).join(words.vocabulary.values.list);
}
