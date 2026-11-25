import { NO_TAKER, NODE_FACT, type NodeFactsAnswer, nodeSetIndexOf } from '@open-northland/sim';

/** What a hex allows (UI.md "View layers"): walking and building, walking only, no way through, or
 *  water for ships. */
export type HexState = 'build' | 'walk' | 'blocked' | 'water';

/** How an object takes a hex: its walk body blocks it, it keeps the hex free beside itself, or a unit,
 *  a vehicle or a signpost stands on it. */
export type HexTake = 'blocks' | 'keeps' | 'holds';

/** What takes a hex: an entity of the world, or a landscape placement of the map by its type. */
export type HexTaker =
  | { readonly kind: 'entity'; readonly id: number }
  | { readonly kind: 'landscape'; readonly typeId: number };

/** One hex as the world answers it. */
export interface Hex {
  readonly state: HexState;
  readonly road: boolean;
  /** Null when nothing takes the hex. */
  readonly take: HexTake | null;
  /** Null when nothing takes it, or a walk block nothing names does. */
  readonly taker: HexTaker | null;
}

/** The state of a node's {@link NODE_FACT} bits: an object's body keeps its blocking on water too. */
export function hexStateOf(facts: number): HexState {
  if ((facts & NODE_FACT.blocked) !== 0) return 'blocked';
  if ((facts & NODE_FACT.water) !== 0) return 'water';
  if ((facts & NODE_FACT.walk) === 0) return 'blocked';
  return (facts & NODE_FACT.build) !== 0 ? 'build' : 'walk';
}

/** How an object takes a node of these {@link NODE_FACT} bits, or null. */
export function hexTakeOf(facts: number): HexTake | null {
  if ((facts & NODE_FACT.blocked) !== 0) return 'blocks';
  if ((facts & NODE_FACT.kept) !== 0) return 'keeps';
  return (facts & NODE_FACT.held) !== 0 ? 'holds' : null;
}

/** Node `(hx, hy)` of `answer`, or null off the map. */
export function hexAt(answer: NodeFactsAnswer, hx: number, hy: number): Hex | null {
  if (hx < 0 || hy < 0 || hx >= answer.width || hy >= answer.height) return null;
  const facts = answer.facts[hy * answer.width + hx] ?? 0;
  const take = hexTakeOf(facts);
  return {
    state: hexStateOf(facts),
    road: (facts & NODE_FACT.road) !== 0,
    take,
    taker: take === null ? null : takerAt(answer, hx, hy),
  };
}

function takerAt(answer: NodeFactsAnswer, hx: number, hy: number): HexTaker | null {
  const index = nodeSetIndexOf(answer.taken, hx, hy);
  const entity = answer.takerEntities[index] ?? NO_TAKER;
  if (entity !== NO_TAKER) return { kind: 'entity', id: entity };
  const typeId = answer.takerLandscapes[index] ?? NO_TAKER;
  return typeId === NO_TAKER ? null : { kind: 'landscape', typeId };
}
