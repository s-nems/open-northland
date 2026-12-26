import type { FootprintCell } from '@open-northland/data';
import type { Fixed } from '../core/fixed.js';
import { defineComponent, type Entity } from '../ecs/world.js';

/** One player-buildable wall segment backed by a `ScriptLandscapeType.wall` record. `gfxIndex` is the
 * map catalog's stable landscape-gfx index; the sim keeps it opaque and reads all rules from the catalog. */
export const Palisade = defineComponent<{
  gfxIndex: number;
  tribe: number;
  built: Fixed;
  /** Detached copies of the selected graphics record's collision cells. A live sim never depends on the
   * app's map catalog continuing to exist after placement. */
  walk: FootprintCell[];
  /** Placement-only occupied body. An open gate retains its closed counterpart's full passage here. */
  placementWalk: FootprintCell[];
  construction: { goodType: number; amount: number }[];
  /** Hitpoints a completed repair strike restores: the source transition-9 valency gain, in hitpoints. */
  repairPerStrike: number;
  /** Exclusive builder claim for an unfinished segment, taken when a builder picks it; its work flag
   * shows from then on. */
  reservation: null | { builder: Entity };
  gate: null | { open: boolean; counterpartGfxIndex: number };
  /** A piece laid on its own and joined end to end (`ScriptLandscapeType.wall.joints`); absent for a
   *  post of a line and the gate cut into one. */
  piece?: true | undefined;
}>('Palisade', 'economy');

/** A completed wall's source-authored walk cells participate in routing. An unfinished marker reserves
 * its plot but remains passable until the single wood-consuming construction strike finishes. */
export const PalisadeBlocking = defineComponent<Record<string, never>>('PalisadeBlocking', 'movement');

/** A destroyed wall or gate's site, left for its owner's builders to raise again once no enemy is near.
 * It rides on the ordinary unfinished `Palisade` shape and stays walkable like any wall site. */
export const WallFoundation = defineComponent<Record<string, never>>('WallFoundation', 'economy');

export const GATE_MODES = ['open', 'closed', 'automatic'] as const;
export type GateMode = (typeof GATE_MODES)[number];

/** Desired policy, independent of the passage state while a mover prevents closing. */
export const GateControl = defineComponent<{ mode: GateMode }>('GateControl', 'economy');
