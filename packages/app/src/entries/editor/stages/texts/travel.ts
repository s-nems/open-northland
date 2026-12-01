import { LANGUAGES, type Language } from '@open-northland/data';
import {
  type MetaDocument,
  type SubMapId,
  TextId,
  type TextsDocument,
} from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { metaWords, type TextPlace, type TextWords } from '@open-northland/editor/texts';

/** The map's texts as they stood at one moment: the meta document and each scope's texts. */
export interface TextDocuments {
  readonly meta: MetaDocument;
  readonly texts: ReadonlyMap<SubMapId | null, TextsDocument>;
}

export function textDocuments(model: MapModel): TextDocuments {
  const texts = new Map<SubMapId | null, TextsDocument>([[null, model.main.texts]]);
  for (const [id, scope] of model.subMaps) texts.set(id, scope.texts);
  return { meta: model.meta, texts };
}

/** A text an undo or redo changed, and the first language its words changed in. */
export interface TextChange {
  readonly place: TextPlace;
  readonly language: Language;
}

/** The first language, in registry order, in which `before` and `now` read differently. */
function changedLanguage(before: TextWords | undefined, now: TextWords | undefined): Language | null {
  return LANGUAGES.find((language) => before?.[language] !== now?.[language]) ?? null;
}

/** The first text whose words differ between `before` and `now`: the map's name, its description, then
 *  each scope's records. The documents share what an edit left unchanged. */
export function changedText(before: TextDocuments, now: TextDocuments): TextChange | null {
  for (const field of ['title', 'description'] as const) {
    const language = changedLanguage(metaWords(before.meta, field), metaWords(now.meta, field));
    if (language !== null) return { place: { kind: field }, language };
  }
  for (const [subMap, texts] of now.texts) {
    const was = before.texts.get(subMap);
    if (was === undefined || was === texts) continue;
    const held = new Map<string, TextWords>(Object.entries(was.texts));
    const holds = new Map<string, TextWords>(Object.entries(texts.texts));
    for (const id of new Set([...held.keys(), ...holds.keys()])) {
      const text = TextId.safeParse(id);
      const language = held.get(id) === holds.get(id) ? null : changedLanguage(held.get(id), holds.get(id));
      if (text.success && language !== null)
        return { place: { kind: 'record', subMap, text: text.data }, language };
    }
  }
  return null;
}
