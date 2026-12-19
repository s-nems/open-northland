import type { ContentSet, EquipCategory } from '@open-northland/data';
import { systems, type WorldSnapshot } from '@open-northland/sim';
import {
  isFemale,
  isMonster,
  isWildlife,
  num,
  playedJobType,
  residenceHomeOf,
  type SnapshotEntity,
  settlerExperienceOf,
  settlersOwnedBy,
} from '@open-northland/world/game/snapshot/index';
import { residentKindOf } from '../tool-panel/residents/projection.js';
import type { ResidentKind } from '../tool-panel/residents/rows.js';
import { PERCENT } from './percent.js';

/** A good in one of a person's equipment slots. */
export interface HeldGood {
  readonly goodType: number;
  readonly slot: EquipCategory;
}

/** One of the seat's people as the people tab counts them. */
export interface SeatPerson {
  readonly id: number;
  /** Who the person is, as the residents window groups its people. */
  readonly kind: ResidentKind;
  /** A monster of the seat's army, whatever job its species is played as. */
  readonly monster: boolean;
  readonly female: boolean;
  /** The job the person is played as: a soldier's class, a hero's own; null for none. */
  readonly jobType: number | null;
  readonly housed: boolean;
  /** Every filled equipment slot; a carried good once per slot it fills. */
  readonly held: readonly HeldGood[];
  /** A fighter's personal fight counter as a whole percent of its full, as his panel shows it; null for
   *  anyone who does not fight. */
  readonly fightPct: number | null;
}

/** Any seat's people off the owner index; the window asks only for the seat it may show. */
export interface StatisticsPeople {
  people(seat: number): readonly SeatPerson[];
}

const SINGLE_SLOTS = ['boots', 'tool', 'weapon', 'armor'] as const;

function fightPctOf(ent: SnapshotEntity): number {
  const points = systems.personalFightPoints(settlerExperienceOf(ent.components));
  return Math.trunc((points * PERCENT) / systems.FIGHT_EXPERIENCE_FULL);
}

function heldGoods(ent: SnapshotEntity): HeldGood[] {
  const eq = ent.components.Equipment as Readonly<Record<string, unknown>> | undefined;
  if (eq === undefined) return [];
  const goodOf = (slot: unknown): number | undefined =>
    num((slot as { goodType?: unknown } | null)?.goodType);
  const held: HeldGood[] = [];
  for (const slot of SINGLE_SLOTS) {
    const goodType = goodOf(eq[slot]);
    if (goodType !== undefined) held.push({ goodType, slot });
  }
  const misc = Array.isArray(eq.misc) ? (eq.misc as unknown[]) : [];
  for (const entry of misc) {
    const goodType = goodOf(entry);
    if (goodType !== undefined) held.push({ goodType, slot: 'misc' });
  }
  return held;
}

/** The reader over the session's latest snapshot: one walk over the seat's settlers per call, so a caller
 *  asks only while it shows them and not every frame. */
export function snapshotPeople(snapshot: () => WorldSnapshot, content: ContentSet): StatisticsPeople {
  return {
    people(seat) {
      const people: SeatPerson[] = [];
      for (const ent of settlersOwnedBy(snapshot(), seat)) {
        if (isWildlife(ent)) continue;
        const jobType = playedJobType(content, ent) ?? null;
        const kind = residentKindOf(content, ent, jobType);
        const monster = isMonster(ent);
        const fights = monster || kind === 'soldier' || kind === 'hero';
        people.push({
          id: ent.id,
          kind,
          monster,
          female: isFemale(ent),
          jobType,
          housed: residenceHomeOf(ent) !== undefined,
          held: heldGoods(ent),
          fightPct: fights ? fightPctOf(ent) : null,
        });
      }
      return people;
    },
  };
}
