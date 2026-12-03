import type { MapNode } from '@open-northland/data';
import { formationCells, type NewMonster, type NewPerson } from '@open-northland/editor/objects';

import { MAX_LONG_LIST_ENTRIES } from '@open-northland/map-format';
import type { OwnedPlacing } from './placing.js';

/** Whom a drag of „Postaw” lays in ranks: a person or a monster. */
type Laid = NewPerson | NewMonster;

/** What a drag of „Postaw” with a person lays: the nodes a person stands on, in ranks, and why none does
 *  or why the map takes none of them, null where they stand. */
export interface SquadPlan {
  readonly cells: readonly MapNode[];
  readonly refusal: string | null;
}

/** Plans the people a drag lays from one node to another. */
export type SquadPlanner = (person: Laid, from: MapNode, to: MapNode) => SquadPlan;

/**
 * The planner of a squad: each node of {@link formationCells} where `placing` lets the person stand, the
 * others skipped; refused whole where the map would hold more units than the format takes. Each node's
 * answer is kept while the script and the person stay, so a drag asks only the nodes it newly covers.
 */
export function squadPlanner(
  placing: Pick<OwnedPlacing, 'refusalAt' | 'refusalText'>,
  script: () => {
    readonly units: readonly unknown[];
  },
): SquadPlanner {
  let kept: {
    readonly script: object;
    readonly person: Laid;
    readonly answers: Map<string, string | null>;
  } | null = null;
  return (person, from, to) => {
    const now = script();
    if (kept?.script !== now || kept.person !== person) kept = { script: now, person, answers: new Map() };
    const { answers } = kept;
    const answer = (at: MapNode): string | null => {
      const key = `${at.hx},${at.hy}`;
      let said = answers.get(key);
      if (said === undefined) {
        said = placing.refusalAt(person, at);
        answers.set(key, said);
      }
      return said;
    };
    const cells: MapNode[] = [];
    let first: string | null = null;
    for (const at of formationCells(from, to)) {
      const refusal = answer(at);
      if (refusal === null) cells.push(at);
      else first ??= refusal;
    }
    if (cells.length === 0) return { cells, refusal: first };
    if (now.units.length + cells.length > MAX_LONG_LIST_ENTRIES)
      return { cells, refusal: placing.refusalText({ refused: 'unitsFull' }, false) };
    return { cells, refusal: null };
  };
}
