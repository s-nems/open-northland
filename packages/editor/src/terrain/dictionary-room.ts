import { GROUND_KINDS } from '@open-northland/data/map-format';
import { type EditorTerrain, MOST_NAMES, type TerrainDictionary } from '../model/index.js';
import type { GroundRules } from './ground-rules.js';

/** Names an edit may add to the terrain's dictionaries, by dictionary. */
type AddedNames = Readonly<Partial<Record<TerrainDictionary, readonly string[]>>>;

/** The patterns and transition records any write of ground may add, whatever its material: every
 *  pattern the rules tile and every record of every kind, since a triangle at its edge may take any
 *  material's pattern and any transition. */
export function groundWriteNames(rules: GroundRules): {
  readonly patterns: readonly string[];
  readonly transitions: readonly string[];
} {
  return {
    patterns: rules.tiledPatterns,
    transitions: GROUND_KINDS.flatMap((_, kind) => rules.transitions.recordsOf(kind)),
  };
}

/** Whether the terrain's dictionaries have room for every name of `added` they do not hold yet. */
export function namesFit(terrain: EditorTerrain, added: AddedNames): boolean {
  return (Object.keys(MOST_NAMES) as TerrainDictionary[]).every((dictionary) => {
    const held = new Set(terrain.names[dictionary]);
    const fresh = new Set((added[dictionary] ?? []).filter((name) => !held.has(name)));
    return held.size + fresh.size <= MOST_NAMES[dictionary];
  });
}

/** Whether the terrain's dictionaries have room for every name a write of the ground `material` may
 *  add: the material and what {@link groundWriteNames} lists. */
export function groundFits(terrain: EditorTerrain, rules: GroundRules, material: string): boolean {
  return namesFit(terrain, { materials: [material], ...groundWriteNames(rules) });
}
