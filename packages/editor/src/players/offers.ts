import { MAP_TRADE_AGREEMENTS_MAX } from '@open-northland/data';
import {
  type GroupId,
  type ScriptDocument,
  type Seat,
  tradeAgreementCount,
  type UnitId,
} from '@open-northland/data/map-format';
import type { IdRefusal } from '../model/index.js';
import { joinGroup } from '../rules/script/groups.js';
import { addGroup, type ThingRefusal } from '../rules/script/things.js';

type Group = ScriptDocument['groups'][number];
type Building = Extract<ScriptDocument['units'][number], { kind: 'building' }>;
export type BuildingsGroup = Extract<Group, { kind: 'buildings' }>;
/** A merchant who comes to a building of the group gives the goods of `give` and gets those of
 *  `take`. */
export type Offer = NonNullable<BuildingsGroup['trades']>[number];

/** The most offers a map holds: the game registers no more. */
export const OFFER_LIMIT = MAP_TRADE_AGREEMENTS_MAX;
/** The amounts an offer's two sides take. Editor design values. */
export const OFFER_AMOUNTS = { min: 1, max: 999 } as const;
/** A new offer: the merchant gives 10 wood and gets 2 iron. Editor design value. */
export const NEW_OFFER: Offer = { give: { good: 'wood', amount: 10 }, take: { good: 'iron', amount: 2 } };

/** A group of buildings that holds a seat's building, its buildings of every seat and its offers. */
interface OfferHolder {
  readonly group: BuildingsGroup;
  readonly buildings: readonly Building[];
  readonly offers: readonly Offer[];
}

/** Why an offer was not added: the map hands the game {@link OFFER_LIMIT} already, or the building's new
 *  group found no id or no room in the list. */
type OfferRefusal = 'full' | ThingRefusal | IdRefusal;

/** An offer's edit: the script it makes, or the script as it was and why. */
interface OfferEdit {
  readonly script: ScriptDocument;
  readonly refused: OfferRefusal | null;
}

/** The groups of buildings with offers that hold a building of `seat`, in the script's order: the offers
 *  a merchant finds at the seat's buildings. */
export function offersOf(script: ScriptDocument, seat: Seat): OfferHolder[] {
  const members = new Map<string, Building[]>();
  for (const unit of script.units) {
    if (unit.kind !== 'building' || unit.group === undefined) continue;
    const held = members.get(unit.group);
    if (held === undefined) members.set(unit.group, [unit]);
    else held.push(unit);
  }
  return script.groups.flatMap((group) => {
    const buildings = members.get(group.id) ?? [];
    if (group.kind !== 'buildings' || (group.trades?.length ?? 0) === 0) return [];
    if (!buildings.some((building) => building.seat === seat)) return [];
    return [{ group, buildings, offers: group.trades ?? [] }];
  });
}

/** `script` with the group `id` of buildings holding `trades`, none for an empty list. */
function withTrades(script: ScriptDocument, id: GroupId, trades: readonly Offer[]): ScriptDocument {
  return {
    ...script,
    groups: script.groups.map((group) => {
      if (group.id !== id || group.kind !== 'buildings') return group;
      const { trades: _, ...rest } = group;
      return trades.length === 0 ? rest : { ...rest, trades: [...trades] };
    }),
  };
}

/**
 * `script` with `offer` after the others of building `building`'s group of buildings. A building in no
 * such group first gets a group of its own, named `name`, or `name 2` and onward where another group has
 * that name, which then holds the offer. Refused at {@link OFFER_LIMIT} offers, or when the new group
 * finds no id or room.
 */
export function addOffer(script: ScriptDocument, building: UnitId, offer: Offer, name: string): OfferEdit {
  if (tradeAgreementCount(script) >= OFFER_LIMIT) return { script, refused: 'full' };
  const unit = script.units.find(
    (each): each is Building => each.id === building && each.kind === 'building',
  );
  if (unit === undefined) throw new Error(`players: the script has no building ${building}`);
  const held = script.groups.find((group) => group.id === unit.group && group.kind === 'buildings');
  if (held?.kind === 'buildings')
    return { script: withTrades(script, held.id, [...(held.trades ?? []), offer]), refused: null };
  const made = addGroup(script, 'buildings', freeName(script, name));
  if (made.id === null) return { script, refused: made.refused ?? 'noFreeId' };
  const joined = joinGroup(made.script, building, made.id).script;
  return { script: withTrades(joined, made.id, [offer]), refused: null };
}

/** `script` with offer `index` of group `id` reading `offer`. */
export function setOffer(script: ScriptDocument, id: GroupId, index: number, offer: Offer): ScriptDocument {
  const group = script.groups.find((each) => each.id === id);
  const trades = group?.kind === 'buildings' ? (group.trades ?? []) : [];
  const held = trades[index];
  if (held === undefined || sameOffer(held, offer)) return script;
  return withTrades(
    script,
    id,
    trades.map((each, at) => (at === index ? offer : each)),
  );
}

/** `script` without offer `index` of group `id`; the group stays, with the buildings it holds. */
export function removeOffer(script: ScriptDocument, id: GroupId, index: number): ScriptDocument {
  const group = script.groups.find((each) => each.id === id);
  const trades = group?.kind === 'buildings' ? (group.trades ?? []) : [];
  if (trades[index] === undefined) return script;
  return withTrades(
    script,
    id,
    trades.filter((_, at) => at !== index),
  );
}

/** `name`, or `name 2`, `name 3` and onward: the first no group of `script` has. */
function freeName(script: ScriptDocument, name: string): string {
  const taken = new Set(script.groups.map((group) => group.label));
  let twin = 1;
  let free = name;
  while (taken.has(free)) {
    twin += 1;
    free = `${name} ${twin}`;
  }
  return free;
}

const sameGoods = (a: Offer['give'], b: Offer['give']): boolean => a.good === b.good && a.amount === b.amount;
const sameOffer = (a: Offer, b: Offer): boolean => sameGoods(a.give, b.give) && sameGoods(a.take, b.take);
