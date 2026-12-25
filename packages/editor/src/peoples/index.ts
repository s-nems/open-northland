import type { CustomGraphic, CustomPeople, SubMapId } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { commitDocumentEdit, type DocumentSwap, type History } from '../history/index.js';
import type { EditableMeta, MapModel } from '../model/index.js';

/** The undo step keys of the peoples dialog. */
export type PeoplesStep = 'add' | 'change' | 'remove';

function stepOf(step: PeoplesStep) {
  return { key: `peoples.steps.${step}`, params: {} };
}

function metaWithPeoples(meta: EditableMeta, peoples: readonly CustomPeople[]): EditableMeta {
  const { peoples: _old, ...rest } = meta;
  return peoples.length === 0 ? rest : { ...rest, peoples: [...peoples] };
}

/** Replaces the map's custom peoples as one undo step. */
export function commitPeoples(
  model: MapModel,
  history: History,
  peoples: readonly CustomPeople[],
  step: PeoplesStep,
): void {
  const base = model.meta;
  const next = metaWithPeoples(base, peoples);
  if (next === base) return;
  commitDocumentEdit(model, history, {
    stage: 'players',
    subMap: null,
    step: stepOf(step),
    swaps: [{ document: 'meta', base, next, parts: ['seats', 'assets'] }],
  });
}

/** A free slug for a new custom people, never one already taken in the content or the map. */
export function nextCustomPeopleId(contentIds: readonly string[], peoples: readonly CustomPeople[]): string {
  const taken = new Set([...contentIds, ...peoples.map((people) => people.id)]);
  let n = 1;
  while (taken.has(`volk-${n}`)) n += 1;
  return `volk-${n}`;
}

/** A free numeric tribe id for a new custom people, above every content and map id. */
export function nextCustomTribeTypeId(
  contentTypeIds: readonly number[],
  peoples: readonly CustomPeople[],
): number {
  const taken = new Set([...contentTypeIds, ...peoples.map((people) => people.typeId)]);
  let id = Math.max(1000, ...taken) + 1;
  while (taken.has(id)) id += 1;
  return id;
}

/** The new custom people copied from Viking: its rules, art and buildable buildings by default. */
export function newCustomPeople(
  id: string,
  typeId: number,
  name: string,
  allowed: readonly number[],
): CustomPeople {
  return {
    id,
    typeId,
    name,
    base: 'viking',
    names: { kind: 'source', tribe: 'viking' },
    settlerArt: { tribe: 'viking' },
    buildings: { allowed: [...new Set(allowed)], looks: [] },
  };
}

const cloneGraphic = (graphic: CustomGraphic): CustomGraphic => ({
  ...graphic,
  palettes: graphic.palettes.map((palette) => ({ ...palette })),
});

/** A deep copy of `people` under a new id, type id and display name. */
export function cloneCustomPeople(
  people: CustomPeople,
  id: string,
  typeId: number,
  name: string,
): CustomPeople {
  return {
    ...people,
    id,
    typeId,
    name,
    ...(people.icon === undefined ? {} : { icon: { ...people.icon } }),
    names:
      people.names.kind === 'source'
        ? { ...people.names }
        : { kind: 'own', male: [...people.names.male], female: [...people.names.female] },
    settlerArt: {
      ...people.settlerArt,
      ...(people.settlerArt.graphics === undefined
        ? {}
        : { graphics: people.settlerArt.graphics.map(cloneGraphic) }),
      ...(people.settlerArt.slots === undefined
        ? {}
        : {
            slots: people.settlerArt.slots.map((slot) => ({
              ...slot,
              ...(slot.graphics === undefined ? {} : { graphics: slot.graphics.map(cloneGraphic) }),
            })),
          }),
    },
    buildings: {
      allowed: [...people.buildings.allowed],
      looks: people.buildings.looks.map((look) => ({
        ...look,
        ...(look.custom === undefined ? {} : { custom: cloneGraphic(look.custom) }),
      })),
    },
  };
}

/** Replaces every exact string `from` in a script document with `to`, keeping unchanged objects. */
function renameTribe(value: unknown, from: string, to: string): unknown {
  if (value === from) return to;
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((item) => {
      const mapped = renameTribe(item, from, to);
      if (mapped !== item) changed = true;
      return mapped;
    });
    return changed ? next : value;
  }
  if (typeof value === 'object' && value !== null) {
    let changed = false;
    const entries = Object.entries(value).map(([key, held]) => {
      const mapped = renameTribe(held, from, to);
      if (mapped !== held) changed = true;
      return [key, mapped] as const;
    });
    return changed ? Object.fromEntries(entries) : value;
  }
  return value;
}

/**
 * Removes custom people `people` from the map as one undo step, moving every seat, person, rule and
 * other script name of it to the people's base people.
 */
export function removeCustomPeople(model: MapModel, history: History, people: CustomPeople): void {
  const base = model.meta;
  const remaining = (base.peoples ?? []).filter((row) => row.id !== people.id);
  const nextMeta = metaWithPeoples(base, remaining);
  const swaps: DocumentSwap[] = [{ document: 'meta', base, next: nextMeta, parts: ['seats', 'assets'] }];
  const scopes: (SubMapId | null)[] = [null, ...base.subMaps.map((sub) => sub.id)];
  for (const subMap of scopes) {
    const doc = subMap === null ? model.main.script : model.subMaps.get(subMap)?.script;
    if (doc === undefined) continue;
    const mapped = renameTribe(doc, people.id, people.base) as ScriptDocument;
    if (mapped !== doc) {
      swaps.push({
        document: 'script',
        subMap,
        base: doc,
        next: mapped,
        parts: ['seats', 'units', 'rules'],
      });
    }
  }
  commitDocumentEdit(model, history, {
    stage: 'players',
    subMap: null,
    step: stepOf('remove'),
    swaps,
  });
}
