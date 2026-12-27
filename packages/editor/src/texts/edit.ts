import {
  type Language,
  MAX_AUTHOR_CHARS,
  type MapTraitLabel,
  MapTraits,
  type SubMapId,
} from '@open-northland/data';
import {
  type BriefingDocument,
  clipText,
  MAX_DESCRIPTION_CHARS,
  MAX_TEXT_CHARS,
  MAX_TITLE_CHARS,
  type MapMusicChoice,
  type Page,
  type PageBlock,
  type TextId,
} from '@open-northland/map-format';
import { commitDocumentEdit, type DocumentSwap, type History, type RecordChange } from '../history/index.js';
import {
  type CatalogueText,
  type EditableMeta,
  type MapContent,
  type MapModel,
  scopeOf,
} from '../model/index.js';
import {
  type MapTextEntry,
  type MetaTextField,
  metaWords,
  type SubMapTextField,
  subMapWords,
  type TextPlace,
} from './map-texts.js';
import {
  BRIEFING_PARTS,
  recordsSwap,
  TEXT_PARTS,
  type TextWords,
  withWords,
  writeRecord,
} from './records.js';
import { textUses } from './uses.js';

/** The undo steps of the Texts stage, each a key under `texts.steps` of the editor catalogue. */
export type TextStep =
  | 'mapName'
  | 'mapDescription'
  | 'subMapTitle'
  | 'subMapDescription'
  | 'modeText'
  | 'modeOn'
  | 'modeOff'
  | 'modeOf'
  | 'ruleText'
  | 'playerName'
  | 'pageText'
  | 'translation'
  | 'newLanguage'
  | 'removeLanguage'
  | 'startTranslation'
  | 'dropText'
  | 'author'
  | 'traits'
  | 'music'
  | 'subMapMusic'
  | 'newPage'
  | 'pageLabel'
  | 'deletePage'
  | 'newBlock'
  | 'moveBlock'
  | 'removeBlock'
  | 'blockStyle'
  | 'blockAlign'
  | 'blockColor'
  | 'blankLines'
  | 'pagePicture'
  | 'pageFilm'
  | 'pageVoice'
  | 'pageView'
  | 'pageMove'
  | 'toSkirmish'
  | 'toScenario';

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

/** The fields the format requires once present, which keep their last language. */
const REQUIRED_FIELDS: ReadonlySet<TextPlace['kind']> = new Set(['title', 'subMapTitle', 'modeTitle']);
/** The longest text each place holds in one language, the format's own bounds. */
const PLACE_CHARS: Readonly<Record<TextPlace['kind'], number>> = {
  title: MAX_TITLE_CHARS,
  subMapTitle: MAX_TITLE_CHARS,
  modeTitle: MAX_TITLE_CHARS,
  description: MAX_DESCRIPTION_CHARS,
  subMapDescription: MAX_DESCRIPTION_CHARS,
  modeDescription: MAX_DESCRIPTION_CHARS,
  record: MAX_TEXT_CHARS,
};

const isEmpty = (words: TextWords): boolean => Object.keys(words).length === 0;

/** `meta` with the meta field `field` holding `words`; an optional field without words leaves. */
function withMetaWords(meta: EditableMeta, field: MetaTextField, words: TextWords): EditableMeta {
  const empty = isEmpty(words);
  switch (field) {
    case 'title':
      return { ...meta, title: words };
    case 'description': {
      const { description: _, ...rest } = meta;
      return empty ? rest : { ...meta, description: words };
    }
    case 'modeTitle':
    case 'modeDescription': {
      const mode = meta.listing.mode;
      if (mode === undefined) throw new Error('texts: the map is no mode of another map');
      const { description: _, ...withoutDescription } = mode;
      const next =
        field === 'modeTitle'
          ? { ...mode, title: words }
          : empty
            ? withoutDescription
            : { ...mode, description: words };
      return { ...meta, listing: { ...meta.listing, mode: next } };
    }
  }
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
    case 'subMapDescription':
      return 'subMapDescription';
    case 'modeTitle':
    case 'modeDescription':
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
  const max = PLACE_CHARS[place.kind];
  const fitted = clipText(trimmed, max);
  const clipped = fitted !== trimmed;
  if (place.kind === 'record') {
    const { texts } = scopeOf(map, place.subMap);
    const records = writeRecord(texts, place.text, language, fitted);
    return { step, subMap: place.subMap, swaps: [recordsSwap(place.subMap, texts, records)], clipped };
  }
  const base = map.meta;
  const words = 'subMap' in place ? subMapWords(base, place.kind, place.subMap) : metaWords(base, place.kind);
  const next = withWords(words, language, fitted);
  const kept = next === words || (REQUIRED_FIELDS.has(place.kind) && isEmpty(next));
  let meta = base;
  if (!kept) {
    meta =
      'subMap' in place
        ? withSubMapWords(base, place.kind, place.subMap, next)
        : withMetaWords(base, place.kind, next);
  }
  return {
    step,
    subMap: null,
    swaps: [{ document: 'meta', base, next: meta, parts: TEXT_PARTS }],
    clipped,
  };
}

/** `meta` with the field `field` of every entry listing sub-map `id` holding `words`; a description
 *  without words leaves. */
function withSubMapWords(
  meta: EditableMeta,
  field: SubMapTextField,
  id: SubMapId,
  words: TextWords,
): EditableMeta {
  const subMaps = meta.subMaps.map((subMap) => {
    if (subMap.id !== id) return subMap;
    if (field === 'subMapTitle') return { ...subMap, title: words };
    const { description: _, ...rest } = subMap;
    return isEmpty(words) ? rest : { ...subMap, description: words };
  });
  return { ...meta, subMaps };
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
 * The map without `language`: every text loses its words in it, an editor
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

  const strip = (meta: EditableMeta, field: MetaTextField): EditableMeta => {
    const words = metaWords(meta, field);
    const next = without(words, REQUIRED_FIELDS.has(field));
    return next === words ? meta : withMetaWords(meta, field, next);
  };
  const base = map.meta;
  let meta = (['title', 'description', 'modeTitle', 'modeDescription'] as const).reduce(strip, base);
  const subMaps = meta.subMaps.map((subMap) => {
    const title = without(subMap.title, true);
    const description = subMap.description === undefined ? undefined : without(subMap.description, false);
    if (title === subMap.title && description === subMap.description) return subMap;
    const { description: _, ...rest } = subMap;
    return description === undefined || isEmpty(description)
      ? { ...rest, title }
      : { ...rest, title, description };
  });
  if (subMaps.some((subMap, at) => subMap !== meta.subMaps[at])) meta = { ...meta, subMaps };
  const swaps: DocumentSwap[] = [{ document: 'meta', base, next: meta, parts: TEXT_PARTS }];

  for (const { subMap, texts: document, briefing } of [map.main, ...map.subMaps.values()]) {
    const changes = new Map<TextId, RecordChange>();
    for (const [id, words] of Object.entries(document.texts)) {
      const next = without(words, false);
      // The document's keys are its text ids.
      if (next !== words) changes.set(id as TextId, { before: words, after: next });
    }
    swaps.push(recordsSwap(subMap, document, changes));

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
  if (page.converted[language] === undefined || Object.keys(page.converted).length === 1) return unchanged;
  const { [language]: dropped = [], ...converted } = page.converted;
  return {
    page: { ...page, converted },
    texts: 1,
    voices: dropped.filter((block) => block.kind === 'voice' && block.asset !== undefined).length,
  };
}

/** The map without the record `text` of a scope's texts document, which nothing names. */
export function dropText(map: MapContent, subMap: SubMapId | null, text: TextId): TextEdit {
  const scope = scopeOf(map, subMap);
  if (textUses(scope).has(text)) throw new Error(`texts: ${text} is named, so it cannot go`);
  const before = scope.texts.texts[text];
  const changes = new Map<TextId, RecordChange>();
  if (before !== undefined) changes.set(text, { before, after: undefined });
  const swaps = [recordsSwap(subMap, scope.texts, changes)];
  return { step: textStep('dropText'), subMap, swaps, clipped: false };
}

/** The map with the author's display name `name`, trimmed and cut to the format's length; an empty
 *  one removes the author. */
export function setAuthor(map: MapContent, name: string): TextEdit {
  const base = map.meta;
  const trimmed = name.trim();
  const fitted = clipText(trimmed, MAX_AUTHOR_CHARS);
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

/** The map labelled `value` under `label` on the map lists, or not labelled there for null; a value the
 *  format does not know throws. */
export function setTrait(map: MapContent, label: MapTraitLabel, value: string | null): TextEdit {
  const base = map.meta;
  const { traits = {}, ...listing } = base.listing;
  const { [label]: held, ...others } = traits;
  let next: EditableMeta = base;
  if ((held ?? null) !== value) {
    const written = MapTraits.parse(value === null ? others : { ...others, [label]: value });
    next = {
      ...base,
      listing: Object.keys(written).length === 0 ? listing : { ...listing, traits: written },
    };
  }
  return {
    step: textStep('traits'),
    subMap: null,
    swaps: [{ document: 'meta', base, next, parts: TEXT_PARTS }],
    clipped: false,
  };
}

/** The map with music `piece`, a piece of the original's or one of the map's recordings, or none, on
 *  the main map (null) or sub-map `subMap`; a sub-map the map does not list throws. */
export function setMusic(map: MapContent, subMap: SubMapId | null, piece: MapMusicChoice | null): TextEdit {
  const base = map.meta;
  const held = (holder: { readonly music?: MapMusicChoice | undefined }): boolean =>
    sameMusic(holder.music ?? null, piece);
  let next: EditableMeta = base;
  if (subMap === null) {
    const { music: _, ...listing } = base.listing;
    if (!held(base.listing))
      next = { ...base, listing: piece === null ? listing : { ...base.listing, music: piece } };
  } else {
    const entry = base.subMaps.find((each) => each.id === subMap);
    if (entry === undefined) throw new Error(`texts: no sub-map ${subMap}`);
    const { music: _, ...without } = entry;
    const written = piece === null ? without : { ...entry, music: piece };
    if (!held(entry))
      next = { ...base, subMaps: base.subMaps.map((each) => (each.id === subMap ? written : each)) };
  }
  return {
    step: textStep(subMap === null ? 'music' : 'subMapMusic'),
    subMap: null,
    swaps: [{ document: 'meta', base, next, parts: TEXT_PARTS }],
    clipped: false,
  };
}

function sameMusic(a: MapMusicChoice | null, b: MapMusicChoice | null): boolean {
  if (a === null || b === null || typeof a === 'string' || typeof b === 'string') return a === b;
  return a.recording === b.recording;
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
