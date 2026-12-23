/** What a wall-family landscape logic row stands in a run: a wall piece, or a gate in either state. */
export type WallRole = 'wall' | 'gateClosed' | 'gateOpen';

/** Wood is the original's palisade; stone is the data pack's own kit of dungeon walls and iron doors. */
export type WallMaterial = 'wood' | 'stone';

export interface WallFamily {
  readonly role: WallRole;
  readonly material: WallMaterial;
}

/** The `landscapetypes.ini` slugs of the wooden wall family: a post and a gate in either state. */
export const WALL_LOGIC_ID = 'wall';
export const CLOSED_GATE_LOGIC_ID = 'wall_gate_closed';
export const OPEN_GATE_LOGIC_ID = 'wall_gate_open';
/** The stone kit's slugs. */
export const STONE_WALL_LOGIC_ID = 'stone_wall';
export const STONE_CLOSED_GATE_LOGIC_ID = 'stone_wall_gate_closed';
export const STONE_OPEN_GATE_LOGIC_ID = 'stone_wall_gate_open';

const WALL_FAMILIES: ReadonlyMap<string, WallFamily> = new Map([
  [WALL_LOGIC_ID, { role: 'wall', material: 'wood' }],
  [CLOSED_GATE_LOGIC_ID, { role: 'gateClosed', material: 'wood' }],
  [OPEN_GATE_LOGIC_ID, { role: 'gateOpen', material: 'wood' }],
  [STONE_WALL_LOGIC_ID, { role: 'wall', material: 'stone' }],
  [STONE_CLOSED_GATE_LOGIC_ID, { role: 'gateClosed', material: 'stone' }],
  [STONE_OPEN_GATE_LOGIC_ID, { role: 'gateOpen', material: 'stone' }],
]);

/** The wall family of a landscape logic row by its slug; undefined for every other row. */
export function wallFamilyOf(logicId: string | undefined): WallFamily | undefined {
  return logicId === undefined ? undefined : WALL_FAMILIES.get(logicId);
}

/**
 * Whether an owned record of the family is drawn through its owner's full player palette. Original
 * behavior for the wooden rows, whose lashings sit on the palette's player ramp. Project rule: the stone
 * kit keeps its own palette, since the dungeon pictures hold no player ramp and would turn every colour.
 */
export function wallTakesOwnerPalette(family: WallFamily): boolean {
  return family.material === 'wood';
}
