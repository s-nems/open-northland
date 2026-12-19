import { groupText, placeText, type Referent, type SentenceContext } from '@open-northland/editor/rules';
import type { ScriptDocument } from '@open-northland/map-format';
import { hasWords, searchWords } from '@open-northland/ui/parts/name-search';
import type { MapNames } from '../../../reading/names.js';
import { shownLabel } from '../../../reading/names.js';

/** The kinds of thing whose users the list shows: „Które używają” offers seats, points, areas, routes
 *  and groups, a thing's „Pokaż te reguły na liście” any of them. */
export type UseKind =
  | 'seat'
  | 'point'
  | 'area'
  | 'square'
  | 'route'
  | 'group'
  | 'tribute'
  | 'signal'
  | 'counter'
  | 'button'
  | 'question';

/** A thing whose users the list can show, as the author finds it by name. */
export interface UseCandidate {
  readonly referent: Referent;
  readonly kind: UseKind;
  readonly name: string;
}

/** Editor design value: the matches the field lists at once. */
const MAX_USE_HITS = 7;

/** The script's seats, points, areas, routes and groups by name, a seat as running text names it and a thing
 *  without a name as a sentence does, so two areas round one centre stay apart by their ranges. */
export function useCandidates(
  script: ScriptDocument,
  names: MapNames,
  context: SentenceContext,
): UseCandidate[] {
  const seats = script.seats.map(
    ({ seat }): UseCandidate => ({ referent: seat, kind: 'seat', name: names.seatText(seat) }),
  );
  const places = script.places.flatMap((place): UseCandidate[] =>
    place.kind === 'square'
      ? []
      : [
          {
            referent: place.id,
            kind: place.kind,
            name: shownLabel(place.label) ?? placeText(place.id, context),
          },
        ],
  );
  const groups = script.groups.map(
    (group): UseCandidate => ({
      referent: group.id,
      kind: 'group',
      name: shownLabel(group.label) ?? groupText(group.id, context),
    }),
  );
  return [...seats, ...places, ...groups];
}

/** The candidates every word of `query` finds in their kind's word and their name; none for a blank
 *  query. */
export function findCandidates(
  candidates: readonly UseCandidate[],
  query: string,
  kinds: Readonly<Record<UseKind, string>>,
): UseCandidate[] {
  const words = searchWords(query);
  if (words.length === 0) return [];
  return candidates
    .filter((candidate) => hasWords(`${kinds[candidate.kind]}\n${candidate.name}`, words))
    .slice(0, MAX_USE_HITS);
}
