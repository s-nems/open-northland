import type { LandscapeKind } from '../landscape.js';
import { familyOf, familyWithout, SNOW_WORD } from '../sections.js';
import { GROUND_NAMES, type GroundName, type LandscapePart, type PartDraw } from './sowing.js';

/** One thing a sowing may place on a ground: graphics it chooses among alike, the draw whose level and ages
 *  it takes, if any, and how often against the sowing's other draws there. */
export interface GroundDraw {
  readonly kinds: readonly LandscapeKind[];
  readonly weight: number;
  readonly draw: PartDraw | undefined;
}

/** What a set's parts place on each ground, and the share of the parts' weight that grows there. */
export interface GroundDraws {
  on(ground: GroundName | null): readonly GroundDraw[];
  share(ground: GroundName | null): number;
}

/** The graphics of `part` on `ground` that stand in for its draw of `graphic` there: those of the snowy
 *  kind of the draw's family. */
function standIns(part: LandscapePart, ground: GroundName | null, graphic: string): readonly string[] {
  const family = familyOf(graphic);
  const names = ground === null ? [] : (part.kinds[ground] ?? []);
  return names.filter((name) => familyWithout(familyOf(name), SNOW_WORD) === family);
}

/**
 * What `parts` place on each ground, each draw at its part's weight shared out by the part's draws: a draw
 * where its graphic grows there, else as the graphics of its family's snowy kind the part has there; a part
 * without draws its graphics there alike. `anywhere`, „Tylko tam, gdzie to rośnie” off, keeps a draw that
 * grows on neither as it is and gives a part without draws its first ground's graphics, so every ground
 * draws every part at its weight. A graphic the content lacks or that stands only on water drops out.
 */
export function groundDraws(
  parts: readonly LandscapePart[],
  kinds: ReadonlyMap<string, LandscapeKind>,
  anywhere: boolean,
): GroundDraws {
  const total = parts.reduce((sum, part) => sum + part.weight, 0);
  const landKinds = (names: readonly string[]): LandscapeKind[] =>
    names.flatMap((name) => {
      const kind = kinds.get(name);
      return kind === undefined || !(kind.ground.anywhere || kind.ground.land) ? [] : [kind];
    });
  const drawsOn = (ground: GroundName | null): readonly GroundDraw[] =>
    parts.flatMap((part): GroundDraw[] => {
      const here = ground === null ? undefined : part.kinds[ground];
      if (part.draws === undefined) {
        const names = here ?? (anywhere ? (Object.values(part.kinds)[0] ?? []) : []);
        const placed = landKinds(names);
        return placed.length === 0 ? [] : [{ kinds: placed, weight: part.weight, draw: undefined }];
      }
      const drawn = part.draws.reduce((sum, draw) => sum + draw.weight, 0);
      return part.draws.flatMap((draw): GroundDraw[] => {
        const weight = drawn === 0 ? 0 : (part.weight * draw.weight) / drawn;
        if (here?.includes(draw.name) === true) {
          const placed = landKinds([draw.name]);
          return placed.length === 0 ? [] : [{ kinds: placed, weight, draw }];
        }
        const instead = landKinds(standIns(part, ground, draw.name));
        if (instead.length > 0) return [{ kinds: instead, weight, draw: undefined }];
        const placed = anywhere ? landKinds([draw.name]) : [];
        return placed.length === 0 ? [] : [{ kinds: placed, weight, draw }];
      });
    });
  const byGround = new Map<GroundName | null, readonly GroundDraw[]>(
    [...GROUND_NAMES, null].map((ground) => [ground, drawsOn(ground)]),
  );
  return {
    on: (ground) => byGround.get(ground) ?? [],
    share: (ground) =>
      total === 0 ? 0 : (byGround.get(ground) ?? []).reduce((sum, draw) => sum + draw.weight, 0) / total,
  };
}
