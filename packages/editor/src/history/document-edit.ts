import type {
  MetaDocument,
  ScriptDocument,
  StringsDocument,
  SubMapId,
  TextId,
} from '@open-northland/data/map-format';
import {
  type CatalogueText,
  type MapModel,
  type ModelPart,
  patchStrings,
  type ScopeDocuments,
  type StageId,
  type TextRecord,
} from '../model/index.js';
import type { History } from './history.js';

/** A record of a strings document before and after an edit; undefined where it is absent. */
export interface RecordChange {
  readonly before: TextRecord | undefined;
  readonly after: TextRecord | undefined;
}

/** One document an edit replaces: the one it was made from (`base`), the one it leaves (`next`), and
 *  the parts of the map model the change touches. An edit of a strings document's records names the
 *  records it changes instead (`textRecords`): its step holds those records alone, and the document
 *  in place is patched with their one side or the other. */
export type DocumentSwap =
  | {
      readonly document: 'textRecords';
      readonly subMap: SubMapId | null;
      readonly base: StringsDocument;
      readonly records: ReadonlyMap<TextId, RecordChange>;
      readonly parts: readonly ModelPart[];
    }
  | {
      readonly document: 'meta';
      readonly base: MetaDocument;
      readonly next: MetaDocument;
      readonly parts: readonly ModelPart[];
    }
  | {
      [Kind in keyof ScopeDocuments]: {
        readonly document: Kind;
        readonly subMap: SubMapId | null;
        readonly base: ScopeDocuments[Kind];
        readonly next: ScopeDocuments[Kind];
        readonly parts: readonly ModelPart[];
      };
    }[keyof ScopeDocuments];

/** An edit of whole documents, one undo step of `stage` named `step`; `subMap` is the scope the step
 *  belongs to, null for the main map and for an edit of the whole map. */
export interface DocumentEdit {
  readonly stage: StageId;
  readonly subMap: SubMapId | null;
  readonly step: CatalogueText;
  readonly swaps: readonly DocumentSwap[];
}

/** How a refusal names each document. */
const DOCUMENT_NAMES: Readonly<Record<DocumentSwap['document'], string>> = {
  meta: 'meta document',
  script: 'script',
  strings: 'strings document',
  textRecords: 'strings document',
  briefing: 'briefing document',
};

/**
 * Puts the documents of `edit` in place, in its order, and records them as one undo step. Refuses an
 * edit made from another document than the one in place, which would undo the edits in between. A
 * document the edit left as it was is not put again; an edit that changed nothing records no step.
 */
export function commitDocumentEdit(model: MapModel, history: History, edit: DocumentEdit): void {
  for (const swap of edit.swaps) {
    if (swap.base !== documentInPlace(model, swap)) {
      throw new Error(
        `map edit: the edit was made from another ${DOCUMENT_NAMES[swap.document]} than the one in place`,
      );
    }
  }
  const changed = edit.swaps.filter(swapChanges);
  if (changed.length === 0) return;
  const put = (side: 'base' | 'next'): void => {
    for (const swap of changed) putDocument(model, swap, side);
  };
  put('next');
  history.record({
    stage: edit.stage,
    subMap: edit.subMap,
    name: edit.step,
    bytes: changed.reduce((bytes, swap) => bytes + heldBytes(swap), 0),
    apply: () => put('next'),
    revert: () => put('base'),
  });
}

/** Whether `swap` changes its document. */
export function swapChanges(swap: DocumentSwap): boolean {
  return swap.document === 'textRecords' ? swap.records.size > 0 : swap.next !== swap.base;
}

function scopeOf(model: MapModel, subMap: SubMapId | null): ScopeDocuments {
  const scope = subMap === null ? model.main : model.subMaps.get(subMap);
  if (scope === undefined) throw new Error(`map edit: the map has no sub-map ${subMap}`);
  return scope;
}

function documentInPlace(model: MapModel, swap: DocumentSwap): object {
  if (swap.document === 'meta') return model.meta;
  return scopeOf(model, swap.subMap)[swap.document === 'textRecords' ? 'strings' : swap.document];
}

/** The records of `records` as one side of their change writes them. */
function writesOf(
  records: ReadonlyMap<TextId, RecordChange>,
  side: 'base' | 'next',
): Map<TextId, TextRecord | undefined> {
  const writes = new Map<TextId, TextRecord | undefined>();
  for (const [id, change] of records) writes.set(id, side === 'base' ? change.before : change.after);
  return writes;
}

function putDocument(model: MapModel, swap: DocumentSwap, side: 'base' | 'next'): void {
  switch (swap.document) {
    case 'meta':
      model.setMeta(swap[side], swap.parts);
      break;
    case 'script':
      model.setDocument(swap.subMap, 'script', swap[side], swap.parts);
      break;
    case 'strings':
      model.setDocument(swap.subMap, 'strings', swap[side], swap.parts);
      break;
    case 'briefing':
      model.setDocument(swap.subMap, 'briefing', swap[side], swap.parts);
      break;
    case 'textRecords': {
      const strings = patchStrings(scopeOf(model, swap.subMap).strings, writesOf(swap.records, side));
      model.setDocument(swap.subMap, 'strings', strings, swap.parts);
      break;
    }
  }
}

/** Bytes of heap a document's objects hold per character of their JSON text: 1.6 measured over the
 *  rules of a script of the largest content script's size, 2.0 over the small test script (V8). */
const HEAP_BYTES_PER_TEXT_CHAR = 2;

const textChars = (value: unknown): number => JSON.stringify(value)?.length ?? 0;

/**
 * The heap a step that swaps a document holds beyond the one in place: the objects of the side the
 * model does not hold, the larger side taken. They are the list entries and record values the two
 * sides do not share, a script's rules among them, and every other field that differs, estimated
 * from their text.
 */
function heldBytes(swap: DocumentSwap): number {
  if (swap.document === 'textRecords') {
    let chars = 0;
    for (const { before, after } of swap.records.values()) chars += textChars(before) + textChars(after);
    return chars * HEAP_BYTES_PER_TEXT_CHAR;
  }
  const sides = { before: 0, after: 0 };
  const add = ([a, b]: readonly [number, number]) => {
    sides.before += a;
    sides.after += b;
  };
  if (swap.document === 'script' && swap.base.folders !== swap.next.folders) {
    const rules = (script: ScriptDocument) => script.folders.flatMap((folder) => folder.rules);
    add(unsharedChars(rules(swap.base), rules(swap.next)));
    add(unsharedChars(swap.base.folders, swap.next.folders, ({ rules: _, ...head }) => textChars(head)));
  }
  const before: ReadonlyMap<string, unknown> = new Map(Object.entries(swap.base));
  const after: ReadonlyMap<string, unknown> = new Map(Object.entries(swap.next));
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(key);
    const next = after.get(key);
    if (old === next || (swap.document === 'script' && key === 'folders')) continue;
    if (Array.isArray(old) && Array.isArray(next)) add(unsharedChars(old, next));
    else if (isRecord(old) && isRecord(next)) add(unsharedChars(Object.values(old), Object.values(next)));
    else add([textChars(old), textChars(next)]);
  }
  return Math.max(sides.before, sides.after) * HEAP_BYTES_PER_TEXT_CHAR;
}

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The text characters `measure` gives the items of `a` that `b` does not hold, and of `b` that `a`
 *  does not hold. */
function unsharedChars<Item>(
  a: readonly Item[],
  b: readonly Item[],
  measure: (item: Item) => number = textChars,
): readonly [number, number] {
  const inA = new Set(a);
  const inB = new Set(b);
  const sum = (items: readonly Item[], other: ReadonlySet<Item>) =>
    items.reduce((chars, item) => (other.has(item) ? chars : chars + measure(item)), 0);
  return [sum(a, inB), sum(b, inA)];
}
