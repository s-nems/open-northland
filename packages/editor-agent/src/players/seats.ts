import type { Seat } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import { shownControl } from '@open-northland/editor/players';
import type { ScriptDocument } from '@open-northland/map-format';
import { readText } from '../words/index.js';

/** `seat 1 "Demetrios"`: a seat by its number and the name the author typed for it in the main map's
 *  texts, as get_problems names it; the number alone where it has none. */
export function seatTitle(model: MapModel, seat: Seat): string {
  const { script, texts } = model.main;
  const entry = script.seats.find((row) => row.seat === seat);
  const typed =
    entry?.name === undefined ? undefined : readText(texts.texts[entry.name], model.meta.language);
  const name = typed?.words.trim() ?? '';
  return name === '' ? `seat ${seat}` : `seat ${seat} ${JSON.stringify(name)}`;
}

/** That the lobby fills each room seat, so a mission meant for fewer players keeps them, and what only
 *  the player can change; null where no seat is the room's. */
export function roomSeatsText(script: ScriptDocument, kind: MapModel['editor']['kind']): string | null {
  const room = script.seats.filter((entry) => shownControl(script, kind, entry) === 'room');
  if (room.length === 0) return null;
  const one = room.length === 1;
  const seats = `${one ? 'Seat' : 'Seats'} ${room.map((entry) => entry.seat).join(', ')}`;
  return `${seats} ${one ? 'is' : 'are'} the lobby's (room): in single player the computer plays ${one ? 'it' : 'them'} unless the lobby leaves ${one ? 'it' : 'them'} out, so a mission meant for fewer players keeps ${one ? 'it' : 'them'}. You do not change seats; the player can set a seat to Computer, Map AI or Closed (out of the match) in the editor's Players stage.`;
}
