import type { ScriptDocument } from '@open-northland/data/map-format';
import type { Referent } from '@open-northland/editor/rules';
import { hasWords, searchWords } from '../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { MapNames } from './names.js';

/** The kinds of thing whose users the list shows: „Które używają” offers seats, points, areas and
 *  groups (UI.md "Rule list"), a thing's „Pokaż te reguły na liście” any of them. */
export type UseKind = 'seat' | 'point' | 'area' | 'square' | 'group' | 'tribute' | 'signal';

/** A thing whose users the list can show, as the author finds it by name. */
export interface UseCandidate {
  readonly referent: Referent;
  readonly kind: UseKind;
  readonly name: string;
}

/** Editor design value: the matches the field lists at once. */
export const MAX_USE_HITS = 7;

/** The script's seats, points, areas and groups, each named as a sentence names it. */
export function useCandidates(
  script: ScriptDocument,
  names: MapNames,
  values: EditorMessages['rules']['vocabulary']['values'],
): UseCandidate[] {
  const seats = script.seats.map(
    ({ seat }): UseCandidate => ({
      referent: seat,
      kind: 'seat',
      name: formatMessage(values.seat, { number: seat, name: names.seatName(seat) ?? '' }),
    }),
  );
  const places = script.places.flatMap((place): UseCandidate[] =>
    place.kind === 'square'
      ? []
      : [
          {
            referent: place.id,
            kind: place.kind,
            name: place.label ?? formatMessage(values.point, { x: place.hx, y: place.hy }),
          },
        ],
  );
  const groups = script.groups.map(
    (group): UseCandidate => ({
      referent: group.id,
      kind: 'group',
      name: group.label ?? String(group.number),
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
