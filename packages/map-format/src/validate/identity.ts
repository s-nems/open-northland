import { MAX_REFUSED_ENTRIES } from '../bounded.js';
import type { MapDocuments } from '../files.js';
import { conditionSlot, signalSlots } from '../script/computer.js';
import {
  type FindingDocument,
  type FindingPath,
  Findings,
  type MapRefusal,
  type RefusalParams,
  type RefusalReason,
  refusal,
} from './findings.js';
import type { ValidatedScope } from './scope.js';

type Key = string | number;
type Repeat<Reason extends RefusalReason, Item> = (item: Item) => RefusalParams[Reason];

/** Stage 5: nothing that must be unique in its scope appears twice. */
export function identityRefusals(map: MapDocuments, scopes: readonly ValidatedScope[]): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  /** Refuses each item of `list` whose key an earlier item already has, and looks no further once
   *  the list has as many repeats as a list may have wrong entries. */
  const unique = <Item, Reason extends RefusalReason>(
    at: FindingDocument,
    list: FindingPath,
    items: readonly Item[],
    key: (item: Item) => Key,
    field: FindingPath,
    reason: Reason,
    params: Repeat<Reason, Item>,
  ): void => {
    const seen = new Set<Key>();
    let repeats = 0;
    for (const [index, item] of items.entries()) {
      const own = key(item);
      if (seen.has(own)) {
        refusals.push(refusal(reason, at, [...list, index, ...field], params(item)));
        if (++repeats === MAX_REFUSED_ENTRIES) return;
      }
      seen.add(own);
    }
  };
  const id = <Item extends { readonly id: string }>(
    at: FindingDocument,
    list: FindingPath,
    items: readonly Item[],
  ) =>
    unique(
      at,
      list,
      items,
      (item) => item.id,
      ['id'],
      'identity.repeatedId',
      (item) => ({ id: item.id }),
    );
  const seat = <Item extends { readonly seat: number }>(
    at: FindingDocument,
    list: FindingPath,
    items: readonly Item[],
  ) =>
    unique(
      at,
      list,
      items,
      (item) => item.seat,
      ['seat'],
      'identity.repeatedSeat',
      ({ seat }) => ({ seat }),
    );
  const slot = <Item extends { readonly slot: number }>(
    at: FindingDocument,
    list: FindingPath,
    items: readonly Item[],
  ) =>
    unique(
      at,
      list,
      items,
      (item) => item.slot,
      ['slot'],
      'identity.repeatedSlot',
      ({ slot }) => ({ slot }),
    );
  const value = (at: FindingDocument, list: FindingPath, items: readonly string[]) =>
    unique(
      at,
      list,
      items,
      (item) => item,
      [],
      'identity.repeatedValue',
      (item) => ({ value: item }),
    );

  /** Refuses each seat of the set `seats` that an earlier entry already lists. */
  const seatSet = (at: FindingDocument, list: FindingPath, seats: readonly number[]) =>
    unique(
      at,
      list,
      seats,
      (listed) => listed,
      [],
      'identity.repeatedSeat',
      (listed) => ({ seat: listed }),
    );

  const meta: FindingDocument = { document: 'meta', subMap: null };
  id(meta, ['subMaps'], map.meta.subMaps);
  value(meta, ['listing', 'types'], map.meta.listing.types);
  unique(
    meta,
    ['assets'],
    map.meta.assets,
    (asset) => asset.id,
    ['id'],
    'identity.repeatedAsset',
    (asset) => ({
      asset: asset.id,
    }),
  );

  for (const { subMap, documents } of scopes) {
    const { script, briefing } = documents;
    const at: FindingDocument = { document: 'script', subMap };
    seat(at, ['seats'], script.seats);
    seat(at, ['computer'], script.computer);
    if (script.lobby !== undefined) {
      seat(at, ['lobby', 'offers'], script.lobby.offers);
      for (const [index, offer] of script.lobby.offers.entries()) {
        value(at, ['lobby', 'offers', index, 'allowed'], offer.allowed);
      }
      seatSet(at, ['lobby', 'hidden'], script.lobby.hidden ?? []);
    }
    const { gearSchedule, deathDrops } = script.modules;
    if (gearSchedule !== undefined) seatSet(at, ['modules', 'gearSchedule', 'seats'], gearSchedule.seats);
    if (deathDrops !== undefined)
      seatSet(at, ['modules', 'deathDrops', 'withheldSeats'], deathDrops.withheldSeats);
    unique(
      at,
      ['relations'],
      script.relations,
      (row) => `${row.from}:${row.to}`,
      [],
      'identity.repeatedRelation',
      ({ from, to }) => ({ from, to }),
    );
    unique(
      at,
      ['relationFlags'],
      script.relationFlags,
      (row) => `${row.kind}:${row.a}:${row.b}`,
      [],
      'identity.repeatedRelationFlag',
      ({ kind, a, b }) => ({ kind, a, b }),
    );
    id(at, ['places'], script.places);
    id(at, ['groups'], script.groups);
    unique(
      at,
      ['groups'],
      script.groups,
      groupNumberKey,
      ['number'],
      'identity.repeatedGroupNumber',
      (group) => ({
        number: group.number,
      }),
    );
    id(at, ['signals'], script.signals);
    slot(at, ['signals'], script.signals);
    id(at, ['tributes'], script.tributes);
    slot(at, ['tributes'], script.tributes);
    id(at, ['units'], script.units);
    for (const [index, unit] of script.units.entries()) {
      if ('stock' in unit && unit.stock !== undefined) {
        unique(
          at,
          ['units', index, 'stock'],
          unit.stock,
          (row) => row.good,
          ['good'],
          'identity.repeatedGood',
          (row) => ({
            good: row.good,
          }),
        );
      }
    }
    id(at, ['folders'], script.folders);
    // Rule ids are unique across the folders, so the folders' rules are looked at as one list.
    const rules = script.folders.flatMap((folder, folderAt) =>
      folder.rules.map((rule, ruleAt) => ({
        id: rule.id,
        path: ['folders', folderAt, 'rules', ruleAt, 'id'],
      })),
    );
    const seenRules = new Set<string>();
    let repeatedRules = 0;
    for (const rule of rules) {
      if (seenRules.has(rule.id)) {
        refusals.push(refusal('identity.repeatedId', at, rule.path, { id: rule.id }));
        if (++repeatedRules === MAX_REFUSED_ENTRIES) break;
      }
      seenRules.add(rule.id);
    }
    // A `signalRaised` condition holds its signal's slot; one naming no signal is the references'.
    const signals = signalSlots(script.signals);
    for (const [index, computer] of script.computer.entries()) {
      value(at, ['computer', index, 'switchedOff'], computer.switchedOff ?? []);
      const held = new Set<number>();
      let repeats = 0;
      for (const [row, condition] of computer.conditions.entries()) {
        const own = conditionSlot(condition, signals);
        if (own === undefined) continue;
        if (held.has(own)) {
          const field = condition.kind === 'signalRaised' ? 'signal' : 'slot';
          const path = ['computer', index, 'conditions', row, field];
          refusals.push(refusal('identity.repeatedSlot', at, path, { slot: own }));
          if (++repeats === MAX_REFUSED_ENTRIES) break;
        }
        held.add(own);
      }
    }

    const pages: FindingDocument = { document: 'briefing', subMap };
    id(pages, ['pages'], briefing.pages);
    unique(
      pages,
      ['pages'],
      briefing.pages,
      (page) => page.label,
      ['label'],
      'identity.repeatedPageLabel',
      (page) => ({
        label: page.label,
      }),
    );
  }
  return refusals;
}

/** The game numbers buildings and animals in one space, people and vehicles each in their own. */
function groupNumberKey(group: { readonly kind: string; readonly number: number }): string {
  const space = group.kind === 'buildings' || group.kind === 'animals' ? 'objects' : group.kind;
  return `${space}:${group.number}`;
}
