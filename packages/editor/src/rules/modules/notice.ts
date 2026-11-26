import type { Language } from '@open-northland/data';
import type { StringsDocument, TextId } from '@open-northland/data/map-format';
import type { RecordChange } from '../../history/index.js';
import type { IdRefusal } from '../../model/index.js';
import { newTextId, writeRecord } from '../../texts/records.js';
import type { ModuleOf } from './module.js';

/** A centre-screen notice of a module: a title and an optional second line, each a text of the map. */
export type ModuleNotice = NonNullable<ModuleOf<'siege'>['attacks']['notice']>;

/** `holder` with `notice`, or without one for undefined. */
export function noticed<Holder extends { readonly notice?: ModuleNotice | undefined }>(
  holder: Holder,
  notice: ModuleNotice | undefined,
): Holder {
  const { notice: _, ...rest } = holder;
  return (notice === undefined ? rest : { ...rest, notice }) as Holder;
}

/** The changes of the map's texts an edit writes. */
type Records = ReadonlyMap<TextId, RecordChange>;

/** A line of the map's texts as an edit leaves it: the text it names, none, and the records it writes;
 *  or refused, the line as it was, when the map has no id left for a new text. */
export interface WrittenLine {
  readonly id: TextId | undefined;
  readonly records: Records;
  readonly refused: IdRefusal | null;
}

/**
 * Line `id` reading `typed` in `language`, its ends trimmed: written into the text it names, or into a
 * new text when it names none. An emptied line names no text, which stays for the Texts stage to list
 * as unused (UI.md „Teksty reguł”).
 */
export function writtenLine(
  strings: StringsDocument,
  id: TextId | undefined,
  language: Language,
  typed: string,
): WrittenLine {
  const text = typed.trim();
  if (text === '') return { id: undefined, records: new Map(), refused: null };
  const named = id ?? newTextId(strings);
  if (named === null) return { id, records: new Map(), refused: 'noFreeId' };
  return { id: named, records: writeRecord(strings, named, language, text), refused: null };
}

/**
 * Line `line` of `notice` reading `typed` in `language`. An emptied title takes the notice out, an
 * emptied second line the line; a second line needs a title. A title written where no notice shows
 * brings back `kept`, a notice whose title the author emptied this session, as far as its texts are
 * still in the map: its title takes the line, and its second line comes back with it. The notice comes
 * back the same object when the texts it names are the same, or when a new text has no id left.
 */
export function writtenNotice(
  strings: StringsDocument,
  notice: ModuleNotice | undefined,
  line: 'title' | 'detail',
  language: Language,
  typed: string,
  kept?: ModuleNotice,
): {
  readonly notice: ModuleNotice | undefined;
  readonly records: Records;
  readonly refused: IdRefusal | null;
} {
  if (line === 'title') {
    const held = (id: TextId | undefined) =>
      id !== undefined && strings.texts[id] !== undefined ? id : undefined;
    const title = writtenLine(strings, notice?.title ?? held(kept?.title), language, typed);
    if (title.refused !== null) return { notice, records: title.records, refused: title.refused };
    if (title.id === undefined) return { notice: undefined, records: title.records, refused: null };
    const detail = notice === undefined ? held(kept?.detail) : undefined;
    const restored = detail === undefined ? { title: title.id } : { title: title.id, detail };
    return { notice: notice ?? restored, records: title.records, refused: null };
  }
  if (notice === undefined) throw new Error('rules: a second line needs a notice with a title');
  const detail = writtenLine(strings, notice.detail, language, typed);
  const { detail: _, ...titled } = notice;
  if (detail.refused !== null || detail.id === notice.detail)
    return { notice, records: detail.records, refused: detail.refused };
  return {
    notice: detail.id === undefined ? titled : { ...titled, detail: detail.id },
    records: detail.records,
    refused: null,
  };
}
