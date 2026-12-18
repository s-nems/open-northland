import { GROUND_WATER } from '@open-northland/data';
import { type GroundTable, type GroundView, groundTable, materialTable } from '@open-northland/map-format';
import { roadKindsIn } from '@open-northland/render/data';
import { materialTiles, type PatternTile } from './pattern-tile.js';
import { type TransitionRecord, type TransitionRules, transitionRules } from './transition-rule.js';

/** The tool that paints a material: „Podłoże” the land materials and void, „Woda” the waters. */
type GroundTool = 'ground' | 'water';

interface GroundMaterial {
  /** The `GfxPattern` edit group that names the material. */
  readonly name: string;
  /** Null for a material no tool paints: one of no listed ground kind (`GROUND_KINDS`) and without a
   *  full set of block patterns, such as the ground the game lays under a house or a road itself. */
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
  /** Whether the material `name` is water, a tool's or one no tool paints. */
  isWater(name: string): boolean;
  /** The pattern a triangle of the material of `rank` takes in the cell `(column, row)`; both
   *  triangles of a cell take the same one. */
  patternAt(rank: number, column: number, row: number): string;
  /** Every pattern {@link patternAt} gives, each once. */
  readonly tiledPatterns: readonly string[];
  /** The road kinds besides the game's own stone road, by ground pattern, in content order. */
  readonly roadKinds: readonly string[];
}

/**
 * The ground rules of `view`'s content: its materials by priority (`materialTable`), each with the
 * tile of patterns its triangles take by position, and the transition rule over `records`, every
 * transition record of the content in its order.
 */
export function groundRules(view: GroundView, records: readonly TransitionRecord[]): GroundRules {
  const table = materialTable(view);
  const grounds = groundTable(view);
  const voidRank = table.voidMaterial;
  // A material is seamless when every one of its patterns says so.
  const patterns = table.names.map(
    (): { names: string[]; textures: (string | null)[]; seamless: boolean } => ({
      names: [],
      textures: [],
      seamless: true,
    }),
  );
  for (const pattern of view.patterns) {
    if (pattern.editName === undefined) continue;
    const rank = table.materialOf(pattern.editName);
    const own = rank === undefined ? undefined : patterns[rank];
    if (own === undefined) continue;
    own.names.push(pattern.editName);
    own.textures.push(pattern.texture);
    if (pattern.seamless !== true) own.seamless = false;
  }
  const tiles: readonly PatternTile[] = materialTiles(table.names, patterns);
  const toolOf = (rank: number): GroundTool | null => {
    if (rank === voidRank) return 'ground';
    const first = tiles[rank]?.names[0];
    if (first === undefined) return null;
    if (tiles[rank]?.names.length === 1 && table.kindOf(first) === undefined) return null;
    return grounds.groundOf(first).kind === GROUND_WATER ? 'water' : 'ground';
  };
  const rankOfName = new Map(table.names.map((name, rank) => [name, rank]));
  const waters = new Set(
    table.names.filter(
      (_name, rank) =>
        rank !== voidRank && grounds.groundOf(tiles[rank]?.names[0] ?? '').kind === GROUND_WATER,
    ),
  );
  return {
    materials: table.names.map((name, rank) => ({ name, tool: toolOf(rank) })),
    grounds,
    transitions: transitionRules(table, grounds, records),
    tiledPatterns: [...new Set(tiles.flatMap((tile) => tile.names))],
    roadKinds: roadKindsIn(
      view.patterns.flatMap(({ editName }) => (editName === undefined ? [] : [editName])),
      new Set(records.flatMap(({ editName }) => (editName === undefined ? [] : [editName]))),
    ),
    rankOf: (name) => rankOfName.get(name) ?? voidRank,
    isWater: (name) => waters.has(name),
    patternAt: (rank, column, row) => {
      const tile = tiles[rank];
      const name = tile?.names[(row % tile.rows) * tile.columns + (column % tile.columns)];
      if (name === undefined)
        throw new RangeError(`ground rules: no pattern of rank ${rank} at cell ${column}, ${row}`);
      return name;
    },
  };
}
