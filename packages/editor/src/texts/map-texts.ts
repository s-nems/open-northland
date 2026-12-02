import type { SubMapId } from '@open-northland/data';
import { isLanguage, LANGUAGES, type Language } from '@open-northland/data';
import type { BriefingDocument, MetaDocument, TextId, TextsDocument } from '@open-northland/map-format';
import {
  type MapContent,
  type MapScopeModel,
  type ScopeDocuments,
  type StringsPatch,
  stringsPatchOf,
} from '../model/index.js';
import { isMissing } from './missing.js';
import type { TextWords } from './records.js';
import { showsText, type TextUse, textUses } from './uses.js';

/** The longest map name and description the editor offers, editor design values;
 *  the format holds longer ones, which a converted map keeps. */
export const OFFERED_NAME_CHARS = 40;
export const OFFERED_DESCRIPTION_CHARS = 240;

/** A text of the meta document that a map holds at most once. */
export type MetaTextField = 'title' | 'description' | 'modeTitle' | 'modeDescription';

/** A text of the meta document that each sub-map has once. */
export type SubMapTextField = 'subMapTitle' | 'subMapDescription';

/** Where a text of the map lives: a field of the meta document, a sub-map's title or description, or a
 *  record of the texts document of the main map (`subMap` null) or of a sub-map. */
export type TextPlace =
  | { readonly kind: MetaTextField }
  | { readonly kind: SubMapTextField; readonly subMap: SubMapId }
  | { readonly kind: 'record'; readonly subMap: SubMapId | null; readonly text: TextId };

/** One text of the map as the Texts stage lists it. */
export interface MapTextEntry {
  readonly place: TextPlace;
  readonly words: TextWords;
  /** What names a record, in {@link textUses} order; none for a text of the meta document. */
  readonly uses: readonly TextUse[];
  /** Whether the game shows it: a text of the meta document always, a record where a use shows it. */
  readonly shown: boolean;
}

const NO_WORDS: TextWords = {};

/** The words of a meta field; none where the map holds no such field. */
export function metaWords(meta: MetaDocument, field: MetaTextField): TextWords {
  switch (field) {
    case 'title':
      return meta.title;
    case 'description':
      return meta.description ?? NO_WORDS;
    case 'modeTitle':
      return meta.listing.mode?.title ?? NO_WORDS;
    case 'modeDescription':
      return meta.listing.mode?.description ?? NO_WORDS;
  }
}

/** The words of the sub-map field `field` of sub-map `id`; none where the map holds no such field.
 *  Throws for a sub-map the map does not list. */
export function subMapWords(meta: MetaDocument, field: SubMapTextField, id: SubMapId): TextWords {
  const found = meta.subMaps.find((subMap) => subMap.id === id);
  if (found === undefined) throw new Error(`texts: the map has no sub-map ${id}`);
  return field === 'subMapTitle' ? found.title : (found.description ?? NO_WORDS);
}

/** The map's texts and the languages they are written in, each answer read off the documents in place. */
export interface MapTexts {
  /**
   * Every text of the map, in order: the meta document's title, description, each sub-map's title and
   * description, and on a map that is a mode the mode's name and detail; then per scope, the main map
   * first, each record the scope names in the order of its first use, then every record nothing names,
   * by id. An entry whose text, uses and place stay is the same object from answer to answer.
   */
  entries(): readonly MapTextEntry[];
  /** The entry at `place`; undefined for a place the map does not hold. */
  entryOf(place: TextPlace): MapTextEntry | undefined;
  /** The languages any text, converted briefing page or recording of the map is written in, in
   *  registry order. */
  languages(): readonly Language[];
  /** How many texts miss `language` ({@link isMissing}) against the map's required language. */
  missingCount(language: Language): number;
}

/** How many patches a reader follows back to the texts it last read before reading anew. */
const MAX_PATCH_CHAIN = 8;

/** What a scope's entries were read from, and what they hold. */
interface ScopeTexts extends ScopeDocuments {
  readonly uses: ReadonlyMap<TextId, readonly TextUse[]>;
  readonly entries: readonly MapTextEntry[];
  /** Each record's place in `entries`. */
  readonly at: ReadonlyMap<TextId, number>;
  /** How many records hold each language. */
  readonly written: ReadonlyMap<Language, number>;
  /** The languages of converted briefing pages and recordings. */
  readonly briefingLanguages: ReadonlySet<Language>;
  /** The language the missing counts are against, and how many records miss each language. */
  readonly required: Language;
  readonly missing: ReadonlyMap<Language, number>;
}

/** Add `sign` times the languages `entry` holds and misses to the counts. */
function count(
  entry: MapTextEntry,
  required: Language,
  sign: 1 | -1,
  written: Map<Language, number>,
  missing: Map<Language, number>,
): void {
  for (const language of Object.keys(entry.words).filter(isLanguage)) {
    written.set(language, (written.get(language) ?? 0) + sign);
  }
  for (const language of LANGUAGES) {
    if (isMissing(entry, language, required)) missing.set(language, (missing.get(language) ?? 0) + sign);
  }
}

/** The languages a briefing holds beside its texts: converted pages and editor pages' recordings. */
function briefingLanguagesOf(briefing: BriefingDocument): Set<Language> {
  const found = new Set<Language>();
  const add = (record: object) => {
    for (const language of Object.keys(record).filter(isLanguage)) found.add(language);
  };
  for (const page of briefing.pages) {
    if ('layout' in page) {
      for (const block of page.layout) if (block.kind === 'voice') add(block.assets);
    } else {
      add(page.converted);
    }
  }
  return found;
}

/** The ids the patches between `from` and `to` wrote, or null when `to` is no patch of `from` within
 *  {@link MAX_PATCH_CHAIN} steps. */
function patchedIds(from: TextsDocument, to: TextsDocument): Set<TextId> | null {
  const ids = new Set<TextId>();
  let at: TextsDocument = to;
  for (let step = 0; step < MAX_PATCH_CHAIN; step++) {
    if (at === from) return ids;
    const patch: StringsPatch | undefined = stringsPatchOf(at);
    if (patch === undefined) return null;
    for (const id of patch.ids) ids.add(id);
    at = patch.from;
  }
  return at === from ? ids : null;
}

/**
 * The texts of `map`. A scope's uses are read again only when its script or briefing is new. When
 * only its texts are new and a patch made them from the ones last read, only the patched records
 * are read again and every other entry keeps its object; otherwise the scope is read anew.
 */
export function mapTexts(map: MapContent): MapTexts {
  const scopes = new Map<SubMapId | null, ScopeTexts>();
  let metaHeld: { readonly meta: MetaDocument; readonly entries: readonly MapTextEntry[] } | null = null;
  let held: {
    readonly parts: readonly (readonly MapTextEntry[])[];
    readonly entries: readonly MapTextEntry[];
  } | null = null;

  const recordEntry = (
    subMap: SubMapId | null,
    text: TextId,
    words: MapTextEntry['words'],
    uses: readonly TextUse[],
  ): MapTextEntry => ({
    place: { kind: 'record', subMap, text },
    words,
    uses,
    shown: uses.some(showsText),
  });

  const readScope = (scope: MapScopeModel, last: ScopeTexts | undefined, required: Language): ScopeTexts => {
    const { subMap, script, briefing, texts } = scope;
    const uses = last?.script === script && last.briefing === briefing ? last.uses : textUses(scope);
    const entries: MapTextEntry[] = [];
    const at = new Map<TextId, number>();
    for (const [text, named] of uses) {
      at.set(text, entries.length);
      entries.push(recordEntry(subMap, text, texts.texts[text] ?? NO_WORDS, named));
    }
    for (const [id, words] of Object.entries(texts.texts)) {
      // The document's keys are its text ids.
      const text = id as TextId;
      if (uses.has(text)) continue;
      at.set(text, entries.length);
      entries.push(recordEntry(subMap, text, words, []));
    }
    const written = new Map<Language, number>();
    const missing = new Map<Language, number>();
    for (const entry of entries) count(entry, required, 1, written, missing);
    const briefingLanguages =
      last?.briefing === briefing ? last.briefingLanguages : briefingLanguagesOf(briefing);
    return { script, briefing, texts, uses, entries, at, written, briefingLanguages, required, missing };
  };

  /** `last` with the records `ids` read again from `texts`; null where a record came or went. */
  const patchScope = (
    last: ScopeTexts,
    texts: TextsDocument,
    ids: ReadonlySet<TextId>,
  ): ScopeTexts | null => {
    const entries = [...last.entries];
    const written = new Map(last.written);
    const missing = new Map(last.missing);
    for (const id of ids) {
      const index = last.at.get(id);
      const old = index === undefined ? undefined : entries[index];
      const words = texts.texts[id];
      if (index === undefined || old === undefined || (words === undefined && old.uses.length === 0)) {
        return null;
      }
      const next = { ...old, words: words ?? NO_WORDS };
      count(old, last.required, -1, written, missing);
      count(next, last.required, 1, written, missing);
      entries[index] = next;
    }
    return { ...last, texts, entries, written, missing };
  };

  const scopeTexts = (scope: MapScopeModel): ScopeTexts => {
    const { subMap, script, briefing, texts } = scope;
    const required = map.meta.language;
    const last = scopes.get(subMap);
    if (last?.script === script && last.briefing === briefing && last.required === required) {
      if (last.texts === texts) return last;
      const ids = patchedIds(last.texts, texts);
      const patched = ids === null ? null : patchScope(last, texts, ids);
      if (patched !== null) {
        scopes.set(subMap, patched);
        return patched;
      }
    }
    const read = readScope(scope, last, required);
    scopes.set(subMap, read);
    return read;
  };

  const metaEntries = (meta: MetaDocument): readonly MapTextEntry[] => {
    if (metaHeld?.meta === meta) return metaHeld.entries;
    const field = (kind: MetaTextField): MapTextEntry => ({
      place: { kind },
      words: metaWords(meta, kind),
      uses: [],
      shown: true,
    });
    const subMapField = (kind: SubMapTextField, subMap: SubMapId): MapTextEntry => ({
      place: { kind, subMap },
      words: subMapWords(meta, kind, subMap),
      uses: [],
      shown: true,
    });
    const entries = [
      field('title'),
      field('description'),
      // A hostile meta document may list one sub-map twice; its texts are those of its first entry.
      ...[...new Set(meta.subMaps.map(({ id }) => id))].flatMap((id) => [
        subMapField('subMapTitle', id),
        subMapField('subMapDescription', id),
      ]),
      ...(meta.listing.mode === undefined ? [] : [field('modeTitle'), field('modeDescription')]),
    ];
    metaHeld = { meta, entries };
    return entries;
  };

  const allScopes = (): ScopeTexts[] => [map.main, ...map.subMaps.values()].map(scopeTexts);

  return {
    entries() {
      const parts = [metaEntries(map.meta), ...allScopes().map((scope) => scope.entries)];
      if (held?.parts.length === parts.length && held.parts.every((part, at) => part === parts[at]))
        return held.entries;
      held = { parts, entries: parts.flat() };
      return held.entries;
    },
    entryOf(place) {
      if (place.kind !== 'record') {
        const subMap = 'subMap' in place ? place.subMap : null;
        return metaEntries(map.meta).find(
          ({ place: held }) => held.kind === place.kind && ('subMap' in held ? held.subMap : null) === subMap,
        );
      }
      const scope = place.subMap === null ? map.main : map.subMaps.get(place.subMap);
      if (scope === undefined) return undefined;
      const texts = scopeTexts(scope);
      const index = texts.at.get(place.text);
      return index === undefined ? undefined : texts.entries[index];
    },
    languages() {
      const found = new Set<Language>();
      for (const { words } of metaEntries(map.meta)) {
        for (const language of Object.keys(words).filter(isLanguage)) found.add(language);
      }
      for (const scope of allScopes()) {
        for (const [language, records] of scope.written) if (records > 0) found.add(language);
        for (const language of scope.briefingLanguages) found.add(language);
      }
      return LANGUAGES.filter((language) => found.has(language));
    },
    missingCount(language) {
      const required = map.meta.language;
      let missing = metaEntries(map.meta).filter((entry) => isMissing(entry, language, required)).length;
      for (const scope of allScopes()) missing += scope.missing.get(language) ?? 0;
      return missing;
    },
  };
}
