import type { Seat } from '@open-northland/data';
import { scriptIndex } from '@open-northland/editor/rules';
import type { ScriptDocument } from '@open-northland/map-format';
import { placeCovers, type TerrainView } from '../terrain/index.js';

/** How many places one spot names and how many rules one place names; the rest are counted. Agent
 *  design values. */
export const MAX_SPOT_PLACES = 3;
export const MAX_PLACE_RULES = 2;

type Place = ScriptDocument['places'][number];

/** A place a plan or a rule's condition reads, with what reads it. */
export interface WatchedPlace {
  readonly place: Place;
  /** The seats whose plan defends it. */
  readonly defendedBy: readonly Seat[];
  /** `a3 "Camp" (defended by seat 1; watched by r4, r9)`. */
  readonly text: string;
}

/** What a computer seat's plan does with a place it names at `path`. */
function planRole(seat: ScriptDocument['computer'][number], path: readonly (string | number)[]): string {
  const [list, index] = path;
  if (list === 'tasks' && typeof index === 'number') {
    const kind = seat.tasks[index]?.kind;
    if (kind === 'defend') return `defended by seat ${seat.seat}`;
    if (kind === 'attack') return `attacked by seat ${seat.seat}`;
  }
  if (list === 'idleArea') return `where seat ${seat.seat}'s idle soldiers wait`;
  return `watched by the plan of seat ${seat.seat}`;
}

/** The places of `view`'s scope a plan or a rule's condition reads, in the order the script holds them;
 *  one pass over the script's index. */
export function watchedPlaces(view: TerrainView): readonly WatchedPlace[] {
  const { script } = view.scope;
  const index = scriptIndex(view.scope);
  return script.places.flatMap((place) => {
    const roles = new Set<string>();
    const defendedBy = new Set<Seat>();
    const rules = new Set<string>();
    for (const use of index.usesOf(place.id)) {
      if (use.where === 'line' && use.list === 'conditions' && !use.skipped) rules.add(use.rule);
      if (use.where !== 'computer') continue;
      const seat = script.computer.find((each) => each.seat === use.seat);
      if (seat === undefined) continue;
      const role = planRole(seat, use.path);
      roles.add(role);
      if (role.startsWith('defended')) defendedBy.add(seat.seat);
    }
    if (roles.size === 0 && rules.size === 0) return [];
    const named = [...rules].slice(0, MAX_PLACE_RULES).map((id) => view.qualified(id));
    const more = rules.size - named.length;
    const watched =
      rules.size === 0 ? [] : [`watched by ${named.join(', ')}${more > 0 ? ` and ${more} more rules` : ''}`];
    const label = place.label === undefined ? '' : ` ${JSON.stringify(place.label)}`;
    return [
      {
        place,
        defendedBy: [...defendedBy],
        text: `${view.qualified(place.id)}${label} (${[...(roles.size === 0 ? [] : [[...roles].join(', ')]), ...watched].join('; ')})`,
      },
    ];
  });
}

/** `in a3 "Camp" (defended by seat 1) and 2 more places`, the watched places covering `node`; null for
 *  none. */
export function coveringText(watched: readonly WatchedPlace[], hx: number, hy: number): string | null {
  const covering = watched.filter(({ place }) => placeCovers(place, hx, hy));
  if (covering.length === 0) return null;
  const named = covering.slice(0, MAX_SPOT_PLACES).map((each) => each.text);
  const more = covering.length - named.length;
  return `in ${named.join(', ')}${more > 0 ? ` and ${more} more places` : ''}`;
}
