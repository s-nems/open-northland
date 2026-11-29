import { LOGIC_TYPE_NONE } from '@open-northland/data';
import type { GroundRules } from '@open-northland/editor/terrain';
import { DEFAULT_NODE_ROUGHNESS } from '@open-northland/sim';
import type { EditorMessages } from '../../../../i18n/editor/index.js';

/** What a ground lets happen on it in the game: building and walking, walking only, nothing, sailing,
 *  or nothing at all on void. */
export type GroundUse = 'build' | 'walk' | 'blocked' | 'water' | 'void';

/** How quickly a walker crosses a ground against land, the ground most of a map is. */
export type GroundPace = 'quicker' | 'usual' | 'slower' | 'slowest';

/** What the game does with a ground, read off the logic type of its pattern. */
export interface GroundPlay {
  readonly use: GroundUse;
  /** Whether plants grow on it and can be sown. */
  readonly plants: boolean;
  /** Null on a ground no one walks on. */
  readonly pace: GroundPace | null;
}

/** The content rows a ground's play is read from: its patterns' logic types and the logic types. */
export interface GroundPlayRows {
  readonly gfxPatterns: readonly { readonly editName?: string | undefined; readonly logicType: number }[];
  readonly trianglePatternTypes: readonly {
    readonly type: number;
    readonly isWater?: boolean | undefined;
    readonly humanCanWalkOn?: boolean | undefined;
    readonly houseCanBeBuildOn?: boolean | undefined;
    readonly bioCanGrowOn?: boolean | undefined;
    readonly moveResistance?: number | undefined;
  }[];
}

/** From this many roughness steps above land a ground walks „much slower”. An editor design value. */
const SLOWEST_STEPS = 2;

function paceOf(resistance: number): GroundPace {
  if (resistance < DEFAULT_NODE_ROUGHNESS) return 'quicker';
  if (resistance === DEFAULT_NODE_ROUGHNESS) return 'usual';
  return resistance < DEFAULT_NODE_ROUGHNESS + SLOWEST_STEPS ? 'slower' : 'slowest';
}

/**
 * The play of every material of `rules`, read off the logic type of the pattern its triangles take at
 * the map's first cell: the pattern of logic type 0 is void, and a logic type the content lacks plays
 * as nothing at all.
 */
export function groundPlays(rules: GroundRules, rows: GroundPlayRows): ReadonlyMap<string, GroundPlay> {
  const logicTypes = new Map(rows.gfxPatterns.map(({ editName, logicType }) => [editName, logicType]));
  const types = new Map(rows.trianglePatternTypes.map((type) => [type.type, type]));
  const plays = new Map<string, GroundPlay>();
  for (const [rank, { name }] of rules.materials.entries()) {
    const logicType = logicTypes.get(rules.patternAt(rank, 0, 0));
    const type = logicType === undefined ? undefined : types.get(logicType);
    const use: GroundUse =
      logicType === LOGIC_TYPE_NONE || type === undefined
        ? 'void'
        : type.isWater === true
          ? 'water'
          : type.humanCanWalkOn !== true
            ? 'blocked'
            : type.houseCanBeBuildOn === true
              ? 'build'
              : 'walk';
    const walks = use === 'build' || use === 'walk';
    plays.set(name, {
      use,
      plants: walks && type?.bioCanGrowOn === true,
      pace: walks ? paceOf(type?.moveResistance ?? DEFAULT_NODE_ROUGHNESS) : null,
    });
  }
  return plays;
}

/** A ground's play in the editor's words: one sentence. */
export function groundPlayText(words: EditorMessages['terrain']['play'], play: GroundPlay): string {
  const parts = [words.use[play.use]];
  if (play.plants) parts.push(words.plants);
  if (play.pace !== null) parts.push(words.pace[play.pace]);
  return parts.join(words.joint);
}
