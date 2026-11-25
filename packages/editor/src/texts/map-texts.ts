import { LANGUAGES, type Language } from '@open-northland/data';
import type { MetaDocument, SubMapId, TextId } from '@open-northland/data/map-format';
import type { MapContent, MapScopeModel, ScopeDocuments } from '../model/index.js';
import { showsText, type TextUse, textUses } from './uses.js';

/** A text in each language it is written in. */
export type TextWords = Readonly<Partial<Record<Language, string>>>;

/** A text of the meta document that a map holds at most once. */
export type MetaTextField = 'title' | 'description' | 'modeName' | 'modeDetail';

/** Where a text of the map lives: a field of the meta document, a sub-map's title, or a record of the
 *  strings document of the main map (`subMap` null) or of a sub-map. */
export type TextPlace =
  | { readonly kind: MetaTextField }
  | { readonly kind: 'subMapTitle'; readonly subMap: SubMapId }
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
    case 'modeName':
      return meta.listing.mode?.name ?? NO_WORDS;
    case 'modeDetail':
      return meta.listing.mode?.detail ?? NO_WORDS;
  }
}

/** The map's texts and the languages they are written in, each answer read off the documents in place. */
export interface MapTexts {
  /**
   * Every text of the map, in order: the meta document's title, description, sub-map titles, and on
   * a map that is a mode the mode's name and detail; then per scope, the main map first, each record
   * the scope names in the order of its first use, then every record nothing names, by id.
   */
  entries(): readonly MapTextEntry[];
  /** The languages any text of the map is written in, in registry order. */
  languages(): readonly Language[];
}

/** What a scope's entries were read from. */
interface ScopeTexts extends ScopeDocuments {
  readonly uses: ReadonlyMap<TextId, readonly TextUse[]>;
  readonly entries: readonly MapTextEntry[];
}

/**
 * The texts of `map`. A scope's uses are read again only when its script or briefing is new, and its
 * entries only when one of its documents is, so an edit of the texts reads no rule.
 */
export function mapTexts(map: MapContent): MapTexts {
  const scopes = new Map<SubMapId | null, ScopeTexts>();
  let metaHeld: { readonly meta: MetaDocument; readonly entries: readonly MapTextEntry[] } | null = null;
  let held: {
    readonly parts: readonly (readonly MapTextEntry[])[];
    readonly entries: readonly MapTextEntry[];
    readonly languages: readonly Language[];
  } | null = null;

  const scopeEntries = (scope: MapScopeModel): readonly MapTextEntry[] => {
    const { subMap, script, briefing, strings } = scope;
    const last = scopes.get(subMap);
    if (last?.script === script && last.briefing === briefing && last.strings === strings)
      return last.entries;
    const uses = last?.script === script && last.briefing === briefing ? last.uses : textUses(scope);
    const entries: MapTextEntry[] = [];
    for (const [text, named] of uses) {
      const words = strings.texts[text] ?? NO_WORDS;
      entries.push({
        place: { kind: 'record', subMap, text },
        words,
        uses: named,
        shown: named.some(showsText),
      });
    }
    for (const [id, words] of Object.entries(strings.texts)) {
      // The document's keys are its text ids.
      const text = id as TextId;
      if (!uses.has(text))
        entries.push({ place: { kind: 'record', subMap, text }, words, uses: [], shown: false });
    }
    scopes.set(subMap, { script, briefing, strings, uses, entries });
    return entries;
  };

  const metaEntries = (meta: MetaDocument): readonly MapTextEntry[] => {
    if (metaHeld?.meta === meta) return metaHeld.entries;
    const field = (kind: MetaTextField): MapTextEntry => ({
      place: { kind },
      words: metaWords(meta, kind),
      uses: [],
      shown: true,
    });
    const entries = [
      field('title'),
      field('description'),
      ...meta.subMaps.map(
        ({ id, title }): MapTextEntry => ({
          place: { kind: 'subMapTitle', subMap: id },
          words: title,
          uses: [],
          shown: true,
        }),
      ),
      ...(meta.listing.mode === undefined ? [] : [field('modeName'), field('modeDetail')]),
    ];
    metaHeld = { meta, entries };
    return entries;
  };

  const current = () => {
    const parts = [metaEntries(map.meta), ...[map.main, ...map.subMaps.values()].map(scopeEntries)];
    if (held?.parts.length === parts.length && held.parts.every((part, at) => part === parts[at]))
      return held;
    const entries = parts.flat();
    const written = new Set<string>();
    for (const { words } of entries) for (const language of Object.keys(words)) written.add(language);
    held = { parts, entries, languages: LANGUAGES.filter((language) => written.has(language)) };
    return held;
  };

  return {
    entries: () => current().entries,
    languages: () => current().languages,
  };
}
