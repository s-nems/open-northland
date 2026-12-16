import { computerReferences } from './computer.js';
import type { ScriptDocument } from './document.js';

type ScriptPlaces = Pick<ScriptDocument, 'places' | 'folders'>;

/** The places of `script` that stand where a group stands, by id. */
export function followingPlaces({ places }: Pick<ScriptPlaces, 'places'>): ReadonlySet<string> {
  return new Set(places.flatMap((place) => ('follows' in place && place.follows ? [place.id] : [])));
}

/** The places a rule of `script` moves, by id, a skipped rule's too. */
export function movedPlaces({ folders }: Pick<ScriptPlaces, 'folders'>): ReadonlySet<string> {
  const moved = new Set<string>();
  for (const { rules } of folders)
    for (const { actions } of rules)
      for (const line of actions) if (line.kind === 'movePlace' && line.place !== null) moved.add(line.place);
  return moved;
}

/** The places a computer plan of `script` names, by id, which stay where they are. */
export function plannedPlaces({ computer }: Pick<ScriptDocument, 'computer'>): ReadonlySet<string> {
  const planned = new Set<string>();
  for (const seat of computer)
    for (const { names, value } of computerReferences(seat))
      if (names === 'place' && typeof value === 'string') planned.add(value);
  return planned;
}
