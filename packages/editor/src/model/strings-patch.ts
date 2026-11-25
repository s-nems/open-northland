import type { StringsDocument, TextId } from '@open-northland/data/map-format';

/** One record of a strings document: a text in each language it is written in. */
export type TextRecord = StringsDocument['texts'][TextId];

/** The records a patch writes; undefined removes one. */
export type RecordWrites = ReadonlyMap<TextId, TextRecord | undefined>;

/** A strings document a patch made: the document it was made from and the records it wrote. */
export interface StringsPatch {
  readonly from: StringsDocument;
  readonly ids: readonly TextId[];
}

const patches = new WeakMap<StringsDocument, StringsPatch>();

/**
 * `base` with `writes` written: every other record is the same object, so a reader that held `base`
 * reads again only the ids the patch names ({@link stringsPatchOf}). The container of the records is
 * copied, the one cost that grows with the document.
 */
export function patchStrings(base: StringsDocument, writes: RecordWrites): StringsDocument {
  const source: Readonly<Record<string, TextRecord>> = base.texts;
  const texts: Record<string, TextRecord> = {};
  // A loop over the keys copies a record of tens of thousands of entries about twice as fast as a
  // spread. The document's keys are its text ids.
  for (const id in source) {
    const written = writes.has(id as TextId) ? writes.get(id as TextId) : source[id];
    if (written !== undefined) texts[id] = written;
  }
  for (const [id, written] of writes) {
    if (written !== undefined && !(id in source)) texts[id] = written;
  }
  const next: StringsDocument = { ...base, texts };
  patches.set(next, { from: base, ids: [...writes.keys()] });
  return next;
}

/** The patch that made `strings`, or undefined for a document no patch made. */
export function stringsPatchOf(strings: StringsDocument): StringsPatch | undefined {
  return patches.get(strings);
}
