import { MAX_MAP_OPTIONS } from '@open-northland/data';
import { MAX_REFUSED_ENTRIES } from '../bounded.js';
import type { MapDocuments } from '../files.js';
import { conditionRef, conditionSlot } from '../script/computer.js';
import { storedIn } from '../script/lines.js';
import { isPointOrArea } from '../script/places.js';
import {
  type FindingDocument,
  type FindingPath,
  Findings,
  type MapRefusal,
  type RefusalParams,
  type RefusalReason,
  refusal,
} from './findings.js';
import { forEachRuleLine } from './lines.js';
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
    for (const [index, place] of script.places.entries())
      if (isPointOrArea(place)) seat(at, ['places', index, 'seatNodes'], place.seatNodes ?? []);
    id(at, ['groups'], script.groups);
    id(at, ['signals'], script.signals);
    id(at, ['tributes'], script.tributes);
    id(at, ['counters'], script.counters ?? []);
    id(at, ['buttons'], script.buttons ?? []);
    id(at, ['questions'], script.questions ?? []);
    if (subMap === null) id(at, ['sharedCounters'], script.sharedCounters ?? []);
    else if (script.sharedCounters !== undefined)
      refusals.push(refusal('identity.sharedOffMain', at, ['sharedCounters'], {}));
    const options: FindingPath[] = [];
    for (const list of ['counters', 'sharedCounters'] as const) {
      for (const [index, { values, option }] of (script[list] ?? []).entries()) {
        const distinct = (path: FindingPath, rows: readonly { readonly value: number }[]) =>
          unique(
            at,
            path,
            rows,
            (row) => String(row.value),
            ['value'],
            'identity.repeatedValue',
            (row) => ({ value: String(row.value) }),
          );
        distinct([list, index, 'values'], values ?? []);
        if (option === undefined) continue;
        distinct([list, index, 'option', 'choices'], option.choices);
        options.push([list, index, 'option']);
      }
    }
    const [first, extra] = [options[0], options[MAX_MAP_OPTIONS]];
    if (subMap !== null && first !== undefined)
      refusals.push(refusal('identity.optionOffMain', at, first, {}));
    else if (extra !== undefined)
      refusals.push(refusal('identity.tooManyOptions', at, extra, { max: MAX_MAP_OPTIONS }));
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
    for (const [folderAt, folder] of script.folders.entries())
      for (const [ruleAt, rule] of folder.rules.entries())
        seatSet(at, ['folders', folderAt, 'rules', ruleAt, 'seats'], rule.seats ?? []);
    // A line that draws among rules names each once.
    forEachRuleLine(script, ({ path, line, fields }) => {
      for (const field of fields) {
        const listed = field.value === 'rules' ? storedIn(line, field) : null;
        if (Array.isArray(listed)) value(at, [...path, field.name], listed.map(String));
      }
    });
    // A `signalRaised` condition holds its signal's slot, so a condition id of that number repeats it.
    for (const [index, computer] of script.computer.entries()) {
      value(at, ['computer', index, 'switchedOff'], computer.switchedOff ?? []);
      for (const [row, task] of computer.tasks.entries())
        if (task.kind === 'setParts') value(at, ['computer', index, 'tasks', row, 'parts'], task.parts);
      const held = new Map<number, string>();
      let repeats = 0;
      for (const [row, condition] of computer.conditions.entries()) {
        const ref = conditionRef(condition);
        const slot = conditionSlot(condition);
        const holder = held.get(slot);
        if (holder !== undefined) {
          const signal = condition.kind === 'signalRaised';
          const path = ['computer', index, 'conditions', row, signal ? 'signal' : 'id'];
          refusals.push(
            holder === ref && !signal
              ? refusal('identity.repeatedId', at, path, { id: ref })
              : refusal('identity.repeatedSlot', at, path, { slot }),
          );
          if (++repeats === MAX_REFUSED_ENTRIES) break;
        }
        held.set(slot, ref);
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
