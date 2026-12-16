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
