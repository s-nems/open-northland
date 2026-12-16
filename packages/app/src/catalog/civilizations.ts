import { VIKING } from './buildings.js';

/**
 * The civilizations one world draws, the first of which is the base: it backs a building type or a
 * character look the other tribes do not skin, and an entity of a tribe whose art was never loaded.
 * Non-empty by construction, so a consumer never needs a fallback of its own.
 */
export type WorldTribes = readonly [number, ...number[]];

/** The `TRIBE_TYPE_HUMAN_*` civilizations (`logicdefines.inc`), viking leading as the base. */
export const FRANK = 2;
export const BYZANTINE = 3;
export const SARACEN = 4;
export const EGYPTIAN = 7;
export const CIVILIZATIONS: WorldTribes = [VIKING, FRANK, BYZANTINE, SARACEN, EGYPTIAN];
