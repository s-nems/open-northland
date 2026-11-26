import { GROUND_WATER } from '@open-northland/data';
import {
  type GroundTable,
  type GroundView,
  groundTable,
  materialTable,
} from '@open-northland/data/map-format';
import { type PatternTile, patternTile } from './pattern-tile.js';
import { type TransitionRecord, type TransitionRules, transitionRules } from './transition-rule.js';

/** The tool that paints a material: „Podłoże” the land materials and void, „Woda” the waters. */
export type GroundTool = 'ground' | 'water';

/** What a vertex of a material is to the height tools: land, water, or the void off the playable map. */
export type MaterialKind = 'land' | 'water' | 'void';

export interface GroundMaterial {
  /** The `GfxPattern` edit group that names the material. */
  readonly name: string;
  readonly kind: MaterialKind;
  /** Null for a material no tool paints: one without a full set of block patterns, other than void. */
  readonly tool: GroundTool | null;
}

/** The ground rules the editor bakes by, read off a content set once. */
export interface GroundRules {
  /** Every material of the content, highest priority first and void last, so a material's rank is
   *  its index and a larger rank is a lower priority. */
  readonly materials: readonly GroundMaterial[];
  /** The ground of every pattern, which the computed lanes read. */
  readonly grounds: GroundTable;
  /** The rule the transition overlays follow. */
  readonly transitions: TransitionRules;
  /** The rank of the material `name`; a name the content lacks ranks as void. */
  rankOf(name: string): number;
  /** The pattern a triangle of the material of `rank` takes in the cell `(column, row)`; both
   *  triangles of a cell take the same one. */
  patternAt(rank: number, column: number, row: number): string;
}

/**
 * The ground rules of `view`'s content: its materials by priority (`materialTable`), each with the
 * tile of patterns its triangles take by position, and the transition rule over `records`, every
 * transition record of the content in its order.
 */
export function groundRules(view: GroundView, records: readonly TransitionRecord[]): GroundRules {
  const table = materialTable(view);
  const grounds = groundTable(view);
  const voidRank = table.names.length - 1;
  const patterns: string[][] = table.names.map(() => []);
  for (const { editName } of view.patterns) {
    if (editName === undefined) continue;
    const rank = table.materialOf(editName);
    if (rank !== undefined) patterns[rank]?.push(editName);
  }
  const tiles: readonly PatternTile[] = table.names.map((name, rank) =>
    patternTile(name, patterns[rank] ?? []),
  );
  const kindOf = (rank: number): MaterialKind => {
    if (rank === voidRank) return 'void';
    return grounds.groundOf(tiles[rank]?.names[0] ?? '').kind === GROUND_WATER ? 'water' : 'land';
  };
  const toolOf = (rank: number): GroundTool | null => {
    if (rank === voidRank) return 'ground';
    if (tiles[rank]?.names.length === 1) return null;
    return kindOf(rank) === 'water' ? 'water' : 'ground';
  };
  const rankOfName = new Map(table.names.map((name, rank) => [name, rank]));
  return {
    materials: table.names.map((name, rank) => ({ name, kind: kindOf(rank), tool: toolOf(rank) })),
    grounds,
    transitions: transitionRules(table, grounds, records),
    rankOf: (name) => rankOfName.get(name) ?? voidRank,
    patternAt: (rank, column, row) => {
      const tile = tiles[rank];
      const name = tile?.names[(row % tile.rows) * tile.columns + (column % tile.columns)];
      if (name === undefined)
        throw new RangeError(`ground rules: no pattern of rank ${rank} at cell ${column}, ${row}`);
      return name;
    },
  };
}
