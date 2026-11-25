import { LANGUAGES, type Language, MUSIC_TYPE_LIMIT } from '@open-northland/data';
import {
  type BriefingDocument,
  MAX_AUTHOR_CHARS,
  MAX_DESCRIPTION_CHARS,
  MAX_TITLE_CHARS,
  type MetaDocument,
  type Page,
  type PageBlock,
  type SubMapId,
  type TextId,
} from '@open-northland/data/map-format';
import { commitDocumentEdit, type DocumentSwap, type History, type RecordChange } from '../history/index.js';
import type { CatalogueText, MapContent, MapModel, MapScopeModel } from '../model/index.js';
import {
  type MapTextEntry,
  type MetaTextField,
  metaWords,
  type TextPlace,
  type TextWords,
} from './map-texts.js';
import { textUses } from './uses.js';

/** The undo steps of the Texts stage, each a key under `texts.steps` of the editor catalogue. */
export type TextStep =
  | 'mapName'
  | 'mapDescription'
  | 'subMapTitle'
  | 'modeText'
  | 'ruleText'
  | 'playerName'
  | 'pageText'
  | 'translation'
  | 'newLanguage'
  | 'removeLanguage'
  | 'dropText'
  | 'author'
  | 'music';

export function textStep(step: TextStep, params: CatalogueText['params'] = {}): CatalogueText {
  return { key: `texts.steps.${step}`, params };
}

/** Documents of the map made from those in place by one edit, with the name of its undo step. A
 *  document the edit left as it was keeps its object. */
export interface TextEdit {
  readonly step: CatalogueText;
  /** The scope the step belongs to; null for the main map and for an edit of the whole map. */
  readonly subMap: SubMapId | null;
  readonly swaps: readonly DocumentSwap[];
  /** The value was longer than the format holds and was cut to fit. */
  readonly clipped: boolean;
}

const TEXT_PARTS = ['texts'] as const;
/** A recording is an asset of the map, so a page that stops naming one changes what an asset check reads. */
const BRIEFING_PARTS = ['texts', 'assets'] as const;
/** The fields the format requires once present, which keep their last language. */
const REQUIRED_FIELDS: ReadonlySet<TextPlace['kind']> = new Set(['title', 'subMapTitle', 'modeName']);
/** The longest text each place holds in one language, the format's own bounds; a record of the
 *  strings document has none of its own. */
const PLACE_CHARS: Readonly<Record<TextPlace['kind'], number | null>> = {
  title: MAX_TITLE_CHARS,
  subMapTitle: MAX_TITLE_CHARS,
  modeName: MAX_TITLE_CHARS,
  description: MAX_DESCRIPTION_CHARS,
  modeDetail: MAX_DESCRIPTION_CHARS,
  record: null,
};

const HIGH_SURROGATE_FIRST = 0xd800;
const HIGH_SURROGATE_LAST = 0xdbff;

/** `text` cut to `max` UTF-16 units, the unit the schemas count, without leaving half a pair. */
function clip(text: string, max: number | null): string {
  if (max === null || text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= HIGH_SURROGATE_FIRST && last <= HIGH_SURROGATE_LAST ? max - 1 : max);
}

/** A swap of the records of the scope's strings that `changes` names; empty for no change. */
function recordSwap(scope: MapScopeModel, changes: ReadonlyMap<TextId, RecordChange>): DocumentSwap {
  return {
    document: 'textRecords',
    subMap: scope.subMap,
    base: scope.strings,
    records: changes,
    parts: TEXT_PARTS,
  };
}

/** `words` with `value` in `language`, trimmed, the languages in registry order; an empty value
 *  removes the language. `words` itself when that changes nothing. */
function withWords(words: TextWords, language: Language, value: string): TextWords {
  const text = value.trim();
  if ((words[language] ?? '') === text) return words;
  const next: Partial<Record<Language, string>> = {};
  for (const each of LANGUAGES) {
    const kept = each === language ? text : words[each];
    if (kept !== undefined && kept !== '') next[each] = kept;
  }
  return next;
}

const isEmpty = (words: TextWords): boolean => Object.keys(words).length === 0;

/** `meta` with the meta field `field` holding `words`; an optional field without words leaves. */
function withMetaWords(meta: MetaDocument, field: MetaTextField, words: TextWords): MetaDocument {
  const empty = isEmpty(words);
  switch (field) {
    case 'title':
      return { ...meta, title: words };
    case 'description': {
      const { description: _, ...rest } = meta;
      return empty ? rest : { ...meta, description: words };
    }
    case 'modeName':
    case 'modeDetail': {
      const mode = meta.listing.mode;
      if (mode === undefined) throw new Error('texts: the map is no mode of another map');
      const { detail: _, ...withoutDetail } = mode;
      const next =
        field === 'modeName' ? { ...mode, name: words } : empty ? withoutDetail : { ...mode, detail: words };
      return { ...meta, listing: { ...meta.listing, mode: next } };
    }
  }
}

function scopeOf(map: MapContent, subMap: SubMapId | null): MapScopeModel {
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  if (scope === undefined) throw new Error(`texts: the map has no sub-map ${subMap}`);
  return scope;
}

/** The step that writes the required language of `entry`, named after what the text is. */
function requiredStep(entry: MapTextEntry): TextStep {
  switch (entry.place.kind) {
    case 'title':
      return 'mapName';
    case 'description':
      return 'mapDescription';
    case 'subMapTitle':
      return 'subMapTitle';
    case 'modeName':
    case 'modeDetail':
      return 'modeText';
    case 'record': {
      const first = entry.uses[0]?.kind;
      if (first === 'seatName' || first === 'seatShortName') return 'playerName';
      return first === 'page' ? 'pageText' : 'ruleText';
    }
  }
}

/**
 * `entry` written as `value` in `language`, trimmed and cut to the length the format holds there; an
 * empty value removes the language. A field the format requires keeps its last language, so emptying
 * it changes nothing. Writing the map's required language is a step named after the text, any other
 * language „tłumaczenie tekstu”.
 */
export function setText(map: MapContent, entry: MapTextEntry, language: Language, value: string): TextEdit {
  const step = textStep(language === map.meta.language ? requiredStep(entry) : 'translation');
  const { place } = entry;
  const trimmed = value.trim();
  const fitted = clip(trimmed, PLACE_CHARS[place.kind]);
  const clipped = fitted !== trimmed;
  if (place.kind === 'record') {
    const scope = scopeOf(map, place.subMap);
    const before = scope.strings.texts[place.text];
    const words = before ?? {};
    const next = withWords(words, language, fitted);
    const changes = new Map<TextId, RecordChange>();
    if (next !== words) changes.set(place.text, { before, after: next });
    return { step, subMap: place.subMap, swaps: [recordSwap(scope, changes)], clipped };
  }
  const base = map.meta;
  const words = place.kind === 'subMapTitle' ? subMapTitle(base, place.subMap) : metaWords(base, place.kind);
  const next = withWords(words, language, fitted);
  const kept = next === words || (REQUIRED_FIELDS.has(place.kind) && isEmpty(next));
  let meta = base;
  if (!kept && place.kind === 'subMapTitle') {
    const subMaps = base.subMaps.map((subMap) =>
      subMap.id === place.subMap ? { ...subMap, title: next } : subMap,
    );
    meta = { ...base, subMaps };
  } else if (!kept && place.kind !== 'subMapTitle') meta = withMetaWords(base, place.kind, next);
  return {
    step,
    subMap: null,
    swaps: [{ document: 'meta', base, next: meta, parts: TEXT_PARTS }],
    clipped,
  };
}

function subMapTitle(meta: MetaDocument, id: SubMapId): TextWords {
  const found = meta.subMaps.find((subMap) => subMap.id === id);
  if (found === undefined) throw new Error(`texts: the map has no sub-map ${id}`);
  return found.title;
}

/** What removing a language takes from the map, for the dialog that asks first. */
export interface LanguageRemoval {
  readonly edit: TextEdit;
  /** The texts that lose their words in the language. */
  readonly texts: number;
  /** The converted briefing pages that lose their text in the language. */
  readonly pages: number;
  /** The recordings no page plays in the language any more; the files stay. */
  readonly voices: number;
}

/**
 * The map without `language` (UI.md "Language bar"): every text loses its words in it, an editor
 * page's voice its recording in it, a converted page its blocks and clips in it. A field the format
 * requires keeps its last language, and a converted page its last one. `name` is how the step names
 * the language. The map's required language cannot go: removing it throws.
 */
export function removeLanguage(map: MapContent, language: Language, name: string): LanguageRemoval {
  if (language === map.meta.language) throw new Error(`texts: ${language} is the required language`);
  let texts = 0;
  let pages = 0;
  let voices = 0;
  const without = (words: TextWords, required: boolean): TextWords => {
    if (words[language] === undefined) return words;
    const next = withWords(words, language, '');
    if (required && isEmpty(next)) return words;
    texts += 1;
    return next;
  };

  const strip = (meta: MetaDocument, field: MetaTextField): MetaDocument => {
    const words = metaWords(meta, field);
    const next = without(words, REQUIRED_FIELDS.has(field));
    return next === words ? meta : withMetaWords(meta, field, next);
  };
  const base = map.meta;
  let meta = (['title', 'description', 'modeName', 'modeDetail'] as const).reduce(strip, base);
  const subMaps = meta.subMaps.map((subMap) => {
    const title = without(subMap.title, true);
    return title === subMap.title ? subMap : { ...subMap, title };
  });
  if (subMaps.some((subMap, at) => subMap !== meta.subMaps[at])) meta = { ...meta, subMaps };
  const swaps: DocumentSwap[] = [{ document: 'meta', base, next: meta, parts: TEXT_PARTS }];

  for (const scope of [map.main, ...map.subMaps.values()]) {
    const { subMap, strings, briefing } = scope;
    const changes = new Map<TextId, RecordChange>();
    for (const [id, words] of Object.entries(strings.texts)) {
      const next = without(words, false);
      // The document's keys are its text ids.
      if (next !== words) changes.set(id as TextId, { before: words, after: next });
    }
    swaps.push(recordSwap(scope, changes));

    let pagesChanged = false;
    const nextPages = briefing.pages.map((page) => {
      const next = pageWithout(page, language);
      if (next.page === page) return page;
      pagesChanged = true;
      pages += next.texts;
      voices += next.voices;
      return next.page;
    });
    const nextBriefing: BriefingDocument = pagesChanged ? { ...briefing, pages: nextPages } : briefing;
    swaps.push({ document: 'briefing', subMap, base: briefing, next: nextBriefing, parts: BRIEFING_PARTS });
  }
  return {
    edit: { step: textStep('removeLanguage', { language: name }), subMap: null, swaps, clipped: false },
    texts,
    pages,
    voices,
  };
}

/** `page` without `language`, with the texts and recordings that went; the same page when none did.
 *  A converted page keeps its last language with its clips. */
function pageWithout(
  page: Page,
  language: Language,
): { readonly page: Page; readonly texts: number; readonly voices: number } {
  const unchanged = { page, texts: 0, voices: 0 };
  if ('layout' in page) {
    let voices = 0;
    const layout = page.layout.flatMap((block): PageBlock[] => {
      if (block.kind !== 'voice' || block.assets[language] === undefined) return [block];
      voices += 1;
      const { [language]: _, ...assets } = block.assets;
      // A voice block without a recording refuses the map.
      return Object.keys(assets).length === 0 ? [] : [{ ...block, assets }];
    });
    return voices === 0 ? unchanged : { page: { ...page, layout }, texts: 0, voices };
  }
  const languages = new Set([...Object.keys(page.converted), ...Object.keys(page.voices ?? {})]);
  if (!languages.has(language) || languages.size === 1) return unchanged;
  const { [language]: dropped, ...converted } = page.converted;
  const { [language]: clips, ...otherVoices } = page.voices ?? {};
  const { voices: _, ...rest } = page;
  return {
    page: { ...rest, converted, ...(Object.keys(otherVoices).length === 0 ? {} : { voices: otherVoices }) },
    texts: dropped === undefined ? 0 : 1,
    voices: clips === undefined ? 0 : Object.keys(clips).length,
  };
}

/** The map without the record `text` of a scope's strings, which nothing names (UI.md „Nieużywane”). */
export function dropText(map: MapContent, subMap: SubMapId | null, text: TextId): TextEdit {
  const scope = scopeOf(map, subMap);
  if (textUses(scope).has(text)) throw new Error(`texts: ${text} is named, so it cannot go`);
  const before = scope.strings.texts[text];
  const changes = new Map<TextId, RecordChange>();
  if (before !== undefined) changes.set(text, { before, after: undefined });
  return { step: textStep('dropText'), subMap, swaps: [recordSwap(scope, changes)], clipped: false };
}

/** The map with the author's display name `name`, trimmed and cut to the format's length; an empty
 *  one removes the author. */
export function setAuthor(map: MapContent, name: string): TextEdit {
  const base = map.meta;
  const trimmed = name.trim();
  const fitted = clip(trimmed, MAX_AUTHOR_CHARS);
  const { author: _, ...rest } = base;
  const next =
    (base.author?.name ?? '') === fitted
      ? base
      : fitted === ''
        ? rest
        : { ...base, author: { name: fitted } };
  return {
    step: textStep('author'),
    subMap: null,
    swaps: [{ document: 'meta', base, next, parts: TEXT_PARTS }],
    clipped: fitted !== trimmed,
  };
}

/** The map with music piece `piece`, or none; a piece the format does not number throws. */
export function setMusic(map: MapContent, piece: number | null): TextEdit {
  if (piece !== null && !(Number.isInteger(piece) && piece >= 0 && piece < MUSIC_TYPE_LIMIT)) {
    throw new Error(`texts: no music piece ${piece}`);
  }
  const base = map.meta;
  const { music: _, ...listing } = base.listing;
  const next =
    (base.listing.music ?? null) === piece
      ? base
      : { ...base, listing: piece === null ? listing : { ...base.listing, music: piece } };
  return {
    step: textStep('music'),
    subMap: null,
    swaps: [{ document: 'meta', base, next, parts: TEXT_PARTS }],
    clipped: false,
  };
}

/** Puts the documents of `edit` in place as one undo step of the Texts stage; refuses an edit made
 *  from other documents than those in place. */
export function commitTextEdit(model: MapModel, history: History, edit: TextEdit): void {
  commitDocumentEdit(model, history, {
    stage: 'texts',
    subMap: edit.subMap,
    step: edit.step,
    swaps: edit.swaps,
  });
}
