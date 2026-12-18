import type { ContentSet, EquipCategory, EquipClass } from '@open-northland/data';
import { systems } from '@open-northland/sim';
import type { ResidentKind } from '../../../tool-panel/residents/rows.js';
import type { SeatPerson } from '../../seat-people.js';
import { jobKeyOf, type PeopleIndex } from './jobs.js';

/** The slots that hold one good each; a row stands for the slot, whichever good fills it. */
export const SINGLE_GEAR_SLOTS = ['tool', 'boots', 'weapon', 'armor'] as const;
export type SingleGearSlot = (typeof SINGLE_GEAR_SLOTS)[number];

/** One good of a row with how many hold it. */
export interface GearGood {
  readonly goodType: number;
  readonly holders: number;
}

/** A trade with how many of its people hold the item. */
export interface GearHolders {
  readonly key: number;
  readonly count: number;
}

export interface GearRow {
  /** A single slot's name, or `misc:<good type>` for a carried good. */
  readonly key: string;
  readonly slot: EquipCategory;
  /** The goods the row counts, the most held first; a carried good's row has its one good. */
  readonly goods: readonly GearGood[];
  readonly holders: readonly number[];
  /** The people the item would do something for who hold none of it. */
  readonly lacking: readonly number[];
  /** The holders by the jobs table's trade, the most first. */
  readonly byTrade: readonly GearHolders[];
}

/** The kinds of person whose gear may change: the grown men, soldiers among them; a hero only carries. */
const MEN: ReadonlySet<ResidentKind> = new Set(['worker', 'civilian', 'soldier']);
const FIGHTERS: ReadonlySet<ResidentKind> = new Set(['soldier', 'hero']);
const CARRIERS: ReadonlySet<ResidentKind> = new Set([...MEN, 'hero']);
const NOBODY: ReadonlySet<ResidentKind> = new Set();

/**
 * Who a carried good does something for, by its effects. A sip against hunger or tiredness serves the
 * men with needs (a hero has none); a heal or a faster walk anyone who may carry it; a blow's or a wound's
 * effect the fighters. Approximation: a wounded civilian drinks a heal too, but the count reads it as
 * the fighters' and the men's alike.
 */
function carriedUsers(equip: EquipClass): ReadonlySet<ResidentKind> {
  const users = new Set<ResidentKind>();
  const add = (kinds: ReadonlySet<ResidentKind>): void => {
    for (const kind of kinds) users.add(kind);
  };
  const restore = equip.restorePct;
  if (restore?.hunger !== undefined || restore?.fatigue !== undefined) add(MEN);
  if (restore?.healthMax !== undefined || equip.walkStepTicksSaved !== undefined) add(CARRIERS);
  if (
    equip.damageDealtPct !== undefined ||
    equip.criticalHit !== undefined ||
    equip.damageTakenPct !== undefined ||
    equip.frostOnHitPct !== undefined
  ) {
    add(FIGHTERS);
  }
  return users.size === 0 ? NOBODY : users;
}

/** Whether a slot's good does something for `person`: a tool for a trade the assistant hands tools to,
 *  boots for any grown man, arms for a soldier, as the sim's equipment rules allow. */
function slotUseful(content: ContentSet, slot: SingleGearSlot, person: SeatPerson): boolean {
  switch (slot) {
    case 'tool':
      return (
        person.kind === 'worker' && person.jobType !== null && systems.toolHelpsJob(content, person.jobType)
      );
    case 'boots':
      return MEN.has(person.kind);
    case 'weapon':
    case 'armor':
      return person.kind === 'soldier';
  }
}

/** A carried good's effects as one key: two goods of the same key stand in for each other, as a small and
 *  a big potion of one kind do. */
function effectKey(equip: EquipClass): string {
  const restore = Object.keys(equip.restorePct ?? {}).sort();
  const effects = (
    ['damageDealtPct', 'criticalHit', 'damageTakenPct', 'walkStepTicksSaved', 'frostOnHitPct'] as const
  ).filter((effect) => equip[effect] !== undefined);
  return [...restore, ...effects].join(',');
}

function byTradeOf(index: PeopleIndex, holders: readonly SeatPerson[]): GearHolders[] {
  const counts = new Map<number, number>();
  for (const person of holders) {
    const key = jobKeyOf(index, person);
    if (key !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key - b.key);
}

/**
 * The seat's equipment: a row per single slot that someone fills or someone lacks, and a row per carried
 * good that someone holds, or that someone lacks while the seat keeps it in stock (`stocked`). Nobody is
 * expected to carry every draught, so one the seat has none of says nothing about its people.
 */
export function gearRows(
  content: ContentSet,
  index: PeopleIndex,
  people: readonly SeatPerson[],
  stocked: (goodType: number) => boolean,
): GearRow[] {
  const rows: GearRow[] = [];
  for (const slot of SINGLE_GEAR_SLOTS) {
    const counts = new Map<number, number>();
    const holders: SeatPerson[] = [];
    const lacking: number[] = [];
    for (const person of people) {
      const held = person.held.find((good) => good.slot === slot);
      if (held !== undefined) {
        holders.push(person);
        counts.set(held.goodType, (counts.get(held.goodType) ?? 0) + 1);
      } else if (slotUseful(content, slot, person)) lacking.push(person.id);
    }
    if (holders.length === 0 && lacking.length === 0) continue;
    const goods = [...counts]
      .map(([goodType, count]) => ({ goodType, holders: count }))
      .sort((a, b) => b.holders - a.holders || a.goodType - b.goodType);
    const first = content.goods.find((good) => good.equip?.category === slot);
    if (goods.length === 0 && first !== undefined) goods.push({ goodType: first.typeId, holders: 0 });
    rows.push({
      key: slot,
      slot,
      goods,
      holders: holders.map((person) => person.id),
      lacking,
      byTrade: byTradeOf(index, holders),
    });
  }
  const carried = content.goods.filter((good) => good.equip?.category === 'misc');
  for (const good of carried) {
    const equip = good.equip;
    if (equip === undefined) continue;
    const key = effectKey(equip);
    const standIns = new Set(
      carried
        .filter((other) => other.equip !== undefined && effectKey(other.equip) === key)
        .map((g) => g.typeId),
    );
    const users = carriedUsers(equip);
    const holders: SeatPerson[] = [];
    const lacking: number[] = [];
    for (const person of people) {
      const own = person.held.filter((held) => held.slot === 'misc');
      if (own.some((held) => held.goodType === good.typeId)) holders.push(person);
      else if (users.has(person.kind) && !own.some((held) => standIns.has(held.goodType))) {
        lacking.push(person.id);
      }
    }
    if (holders.length === 0 && (lacking.length === 0 || !stocked(good.typeId))) continue;
    rows.push({
      key: `misc:${good.typeId}`,
      slot: 'misc',
      goods: [{ goodType: good.typeId, holders: holders.length }],
      holders: holders.map((person) => person.id),
      lacking,
      byTrade: byTradeOf(index, holders),
    });
  }
  return rows;
}

/** How many trades the "who has it" cell names before it sums the rest as others. */
export const NAMED_TRADES = 2;

/** The trades a "who has it" cell names and the holders it sums as others: every trade when one more
 *  would only replace the others' count. */
export function namedHolders(byTrade: readonly GearHolders[]): {
  readonly named: readonly GearHolders[];
  readonly others: number;
} {
  if (byTrade.length <= NAMED_TRADES + 1) return { named: byTrade, others: 0 };
  const named = byTrade.slice(0, NAMED_TRADES);
  const others = byTrade.slice(NAMED_TRADES).reduce((sum, trade) => sum + trade.count, 0);
  return { named, others };
}
