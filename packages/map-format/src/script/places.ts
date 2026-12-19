import { computerReferences } from './computer.js';
import type { Place, ScriptDocument } from './document.js';

type ScriptPlaces = Pick<ScriptDocument, 'places' | 'folders'>;

/** A point or an area: the places that may follow a group, be moved, and be one for each seat. */
export type PointOrArea = Extract<Place, { readonly kind: 'point' | 'area' }>;
export const isPointOrArea = (place: Place): place is PointOrArea =>
  place.kind === 'point' || place.kind === 'area';
/** The nodes `place` holds on the map: its own, each seat's, or the ones a route leads through. */
export function placeNodes(place: Place): readonly { readonly hx: number; readonly hy: number }[] {
  if (place.kind === 'route') return place.nodes;
  return isPointOrArea(place) ? [place, ...(place.seatNodes ?? [])] : [place];
}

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
