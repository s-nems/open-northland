import type { CustomItem, MapBalance, SubMapId } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { commitDocumentEdit, type DocumentSwap, type History } from '../history/index.js';
import type { EditableMeta, MapModel } from '../model/index.js';

/** The undo step keys of the items dialog. */
export type ItemsStep = 'add' | 'change' | 'remove';

function stepOf(step: ItemsStep) {
  return { key: `items.steps.${step}`, params: {} };
}

function metaWithItems(meta: EditableMeta, items: readonly CustomItem[]): EditableMeta {
  const { items: _old, ...rest } = meta;
  return items.length === 0 ? rest : { ...rest, items: [...items] };
}

/** Replaces the map's custom items as one undo step. */
export function commitItems(
  model: MapModel,
  history: History,
  items: readonly CustomItem[],
  step: ItemsStep,
): void {
  const base = model.meta;
  const next = metaWithItems(base, items);
  if (next === base) return;
  commitDocumentEdit(model, history, {
    stage: 'rules',
    subMap: null,
    step: stepOf(step),
    swaps: [{ document: 'meta', base, next, parts: ['rules', 'assets'] }],
  });
}

/** A free slug for a new custom item, never one already taken in the content or the map. */
export function nextCustomItemId(contentIds: readonly string[], items: readonly CustomItem[]): string {
  const taken = new Set([...contentIds, ...items.map((item) => item.id)]);
  let n = 1;
  while (taken.has(`item-${n}`)) n += 1;
  return `item-${n}`;
}

/** A free numeric good id for a new custom item, above every content and map id. */
export function nextCustomItemTypeId(
  contentTypeIds: readonly number[],
  items: readonly CustomItem[],
): number {
  const taken = new Set([...contentTypeIds, ...items.map((item) => item.typeId)]);
  let id = Math.max(1000, ...taken) + 1;
  while (taken.has(id)) id += 1;
  return id;
}

/** The new custom item copied from `base`: its slot and base icon, with no value overrides. */
export function newCustomItem(
  id: string,
  typeId: number,
  name: string,
  base: string,
  slot: CustomItem['slot'],
): CustomItem {
  return {
    id,
    typeId,
    name,
    base,
    slot,
    icon: { kind: 'good', good: base },
  };
}

/** A deep copy of `item` under a new id, type id and display name. */
export function cloneCustomItem(item: CustomItem, id: string, typeId: number, name: string): CustomItem {
  return {
    ...item,
    id,
    typeId,
    name,
    icon: { ...item.icon },
    ...(item.ground === undefined ? {} : { ground: { ...item.ground } }),
    ...(item.values === undefined
      ? {}
      : {
          values: {
            ...item.values,
            ...(item.values.restorePct === undefined ? {} : { restorePct: { ...item.values.restorePct } }),
            ...(item.values.criticalHit === undefined ? {} : { criticalHit: { ...item.values.criticalHit } }),
            ...(item.values.weaponDamage === undefined
              ? {}
              : { weaponDamage: item.values.weaponDamage.map((entry) => ({ ...entry })) }),
          },
        }),
  };
}

/** Replaces every exact string `from` in a script document with `to`, keeping unchanged objects. */
function renameName(value: unknown, from: string, to: string): unknown {
  if (value === from) return to;
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((entry) => {
      const mapped = renameName(entry, from, to);
      if (mapped !== entry) changed = true;
      return mapped;
    });
    return changed ? next : value;
  }
  if (typeof value === 'object' && value !== null) {
    let changed = false;
    const entries = Object.entries(value).map(([key, held]) => {
      const mapped = renameName(held, from, to);
      if (mapped !== held) changed = true;
      return [key, mapped] as const;
    });
    return changed ? Object.fromEntries(entries) : value;
  }
  return value;
}

function renamedBalance(balance: MapBalance | undefined, from: string, to: string): MapBalance | undefined {
  if (balance?.weapons === undefined) return balance;
  let changed = false;
  const weapons = balance.weapons.map((row) => {
    if (row.weapon !== from) return row;
    changed = true;
    return { ...row, weapon: to };
  });
  return changed ? { ...balance, weapons } : balance;
}

/**
 * Removes custom item `item` from the map as one undo step, moving every rule name and balance entry
 * of it to the item's base item, and every item icon and ground graphic that showed it to the base.
 */
export function removeCustomItem(model: MapModel, history: History, item: CustomItem): void {
  const base = model.meta;
  const remaining = (base.items ?? []).filter((row) => row.id !== item.id);
  const icons = remaining.map((row) => {
    let next = row;
    if (row.icon.kind === 'good' && row.icon.good === item.id) {
      next = { ...next, icon: { kind: 'good' as const, good: item.base } };
    }
    if (row.ground?.kind === 'good' && row.ground.good === item.id) {
      next = { ...next, ground: { kind: 'good' as const, good: item.base } };
    }
    return next;
  });
  const nextMeta = metaWithItems(base, icons);
  const balance = renamedBalance(nextMeta.balance, item.id, item.base);
  const metaNext = balance === nextMeta.balance ? nextMeta : { ...nextMeta, balance };
  const swaps: DocumentSwap[] = [{ document: 'meta', base, next: metaNext, parts: ['rules', 'assets'] }];
  const scopes: (SubMapId | null)[] = [null, ...base.subMaps.map((sub) => sub.id)];
  for (const subMap of scopes) {
    const doc = subMap === null ? model.main.script : model.subMaps.get(subMap)?.script;
    if (doc === undefined) continue;
    const mapped = renameName(doc, item.id, item.base) as ScriptDocument;
    if (mapped !== doc) {
      swaps.push({
        document: 'script',
        subMap,
        base: doc,
        next: mapped,
        parts: ['units', 'rules'],
      });
    }
  }
  commitDocumentEdit(model, history, {
    stage: 'rules',
    subMap: null,
    step: stepOf('remove'),
    swaps,
  });
}
