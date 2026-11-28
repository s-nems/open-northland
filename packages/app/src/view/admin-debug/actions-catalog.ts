import { type Command, components, type Entity } from '@open-northland/sim';

/** `any` picks a building, settler or vehicle; `erasable` a resource node, berry bush or ground pile. */
export type DebugTargetKind = 'settler' | 'building' | 'any' | 'erasable';

export interface DebugAction {
  readonly id: 'kill' | 'satisfy' | 'starve' | 'chill' | 'freeze' | 'fill' | 'finish' | 'health' | 'erase';
  readonly targetKind: DebugTargetKind;
  readonly command: (target: Entity, healthPercent?: number) => Command;
  /** A held press keeps acting on what passes under the pointer, as a held spawn keeps dropping. */
  readonly sweeps?: boolean;
}

const { FROST_FULL } = components;
/** Clicks of the chill action that freeze a body, less what melts between them. */
const CHILLS_TO_FREEZE = 4;

// Raw `debugSetNeeds` levels are the inverse of the buttons' satisfaction wording: 0 is sated, 100 starving.
const NEED_RAW_SATED = 0;
const NEED_RAW_MAXED = 100;

function setAllNeeds(target: Entity, rawPct: number): Command {
  return { kind: 'debugSetNeeds', target, hunger: rawPct, fatigue: rawPct, piety: rawPct, enjoyment: rawPct };
}

/** Listed in the panel's button order. */
export const DEBUG_ACTIONS: readonly DebugAction[] = [
  {
    id: 'health',
    targetKind: 'any',
    command: (target, percent = 1) => ({ kind: 'debugSetHealth', target, percent }),
  },
  {
    id: 'kill',
    targetKind: 'any',
    command: (target) => ({ kind: 'debugKill', target }),
  },
  {
    id: 'satisfy',
    targetKind: 'settler',
    command: (target) => setAllNeeds(target, NEED_RAW_SATED),
  },
  {
    id: 'starve',
    targetKind: 'settler',
    command: (target) => setAllNeeds(target, NEED_RAW_MAXED),
  },
  {
    id: 'chill',
    targetKind: 'settler',
    command: (target) => ({ kind: 'debugChill', target, points: FROST_FULL / CHILLS_TO_FREEZE }),
  },
  {
    id: 'freeze',
    targetKind: 'settler',
    command: (target) => ({ kind: 'debugChill', target, points: FROST_FULL }),
  },
  {
    id: 'fill',
    targetKind: 'building',
    command: (target) => ({ kind: 'debugFillStockpile', target }),
  },
  {
    id: 'finish',
    targetKind: 'building',
    command: (target) => ({ kind: 'debugCompleteConstruction', target }),
  },
  {
    id: 'erase',
    targetKind: 'erasable',
    command: (target) => ({ kind: 'debugErase', target }),
    sweeps: true,
  },
];
