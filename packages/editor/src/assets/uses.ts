import { type AssetId, isLanguage, type Language, type SubMapId } from '@open-northland/data';
import { assetReferences, type PageId, type QuestionId, type RuleId } from '@open-northland/map-format';
import type { MapContent } from '../model/index.js';

/** A place that shows or plays an asset: the map's menu picture, the music of the main map (`subMap`
 *  null) or a sub-map, a film whose poster (`language` null) or subtitles in a language it is, a
 *  briefing page, a recording in the language it speaks, a rule that plays a recording or a film, or a
 *  question that shows a picture beside its words. */
export type AssetUse =
  | { readonly kind: 'mapPicture' }
  | { readonly kind: 'itemIcon'; readonly item: string }
  | { readonly kind: 'itemGround'; readonly item: string }
  | { readonly kind: 'peopleIcon'; readonly people: string }
  | { readonly kind: 'peopleGraphic'; readonly people: string }
  | { readonly kind: 'buildingGraphic'; readonly people: string }
  | {
      readonly kind: 'question';
      readonly subMap: SubMapId | null;
      readonly question: QuestionId;
      /** The question's label; undefined for one without. */
      readonly label: string | undefined;
    }
  | { readonly kind: 'music'; readonly subMap: SubMapId | null }
  | { readonly kind: 'film'; readonly film: AssetId; readonly language: Language | null }
  | {
      readonly kind: 'rule';
      readonly subMap: SubMapId | null;
      readonly rule: RuleId;
      /** The rule's place in run order, from 1. */
      readonly number: number;
      /** The rule's label; undefined for one without. */
      readonly label: string | undefined;
      /** A line of the rule plays the recording as music. */
      readonly music: boolean;
    }
  | {
      readonly kind: 'page';
      readonly subMap: SubMapId | null;
      readonly page: PageId;
      readonly label: string;
      /** The language a recording speaks; null for a picture or a film. */
      readonly language: Language | null;
      /** Its place, from 1, among the `of` pictures or films the page shows, in the order the page
       *  holds them, or among the recordings the page plays in `language`, in the order it plays them;
       *  each file counted once. */
      readonly at: number;
      readonly of: number;
    };

/** A page's use while its page is still read: `of` is set once every file of the page is known. */
type Placed = { -readonly [Key in keyof PageUse]: PageUse[Key] };
type PageUse = Extract<AssetUse, { readonly kind: 'page' }>;
type RuleUse = {
  -readonly [Key in keyof Extract<AssetUse, { readonly kind: 'rule' }>]: Extract<
    AssetUse,
    { readonly kind: 'rule' }
  >[Key];
};

/** Where a reference into a briefing document finds its page: `['pages', <index>, ...]`. */
const PAGE_INDEX_AT = 1;
/** Where a reference into a script finds its rule: `['folders', <index>, 'rules', <index>, ...]`, or
 *  its question: `['questions', <index>, 'picture']`. */
const FOLDER_INDEX_AT = 1;
const RULE_INDEX_AT = 3;
const QUESTIONS_FIELD = 'questions';
const QUESTION_INDEX_AT = 1;
/** Where a sub-map's music finds its sub-map: `['subMaps', <index>, 'music']`, and a film's poster
 *  or subtitles their film: `['assets', <index>, 'poster' | 'subtitles', <language>?]`. */
const SUB_MAP_INDEX_AT = 1;
const FILM_INDEX_AT = 1;
/** The field of a rule line that names the music it plays. */
const MUSIC_FIELD = 'music';

/**
 * The places that use each asset the map names, in the order the format reads them: the menu
 * picture and the music, then the films the map lists, which use their posters and subtitles, then
 * the pages of the main map and of each sub-map, then their questions and rules; a rule that plays a
 * recording or a film several times uses it once. A page that shows the same picture in several languages uses it
 * once; a recording is a use per language. An asset nothing names has no entry.
 */
export function assetUses(map: MapContent): ReadonlyMap<AssetId, readonly AssetUse[]> {
  const scopes = [map.main, ...map.subMaps.values()];
  const briefings = scopes.map((scope) => ({
    subMap: scope.subMap,
    documents: { briefing: scope.briefing, script: scope.script },
  }));
  const uses = new Map<AssetId, AssetUse[]>();
  const seen = new Set<string>();
  /** Each rule's use of each asset, which a later line playing it as music marks so. */
  const ruled = new Map<string, RuleUse>();
  /** The uses of each page's pictures and of its recordings in each language, in the page's order,
   *  which is the order the format reads them in. */
  const shown = new Map<string, Placed[]>();
  const add = (id: AssetId, use: AssetUse) => {
    const list = uses.get(id);
    if (list === undefined) uses.set(id, [use]);
    else list.push(use);
  };
  for (const { at, path, id, kind } of assetReferences(map, briefings)) {
    const scope = scopes.find((each) => each.subMap === at.subMap);
    if (at.document === 'meta') {
      const [field] = path;
      if (field === 'picture') add(id, { kind: 'mapPicture' });
      else if (field === 'listing') add(id, { kind: 'music', subMap: null });
      else if (field === 'items') {
        const index = path[1];
        const item = typeof index === 'number' ? map.meta.items?.[index]?.id : undefined;
        if (item !== undefined && path[2] === 'icon') add(id, { kind: 'itemIcon', item });
        else if (item !== undefined && path[2] === 'ground') add(id, { kind: 'itemGround', item });
      } else if (field === 'peoples') {
        const index = path[1];
        const people = typeof index === 'number' ? map.meta.peoples?.[index]?.id : undefined;
        if (people !== undefined) {
          if (path[2] === 'icon') add(id, { kind: 'peopleIcon', people });
          else if (path[2] === 'settlerArt') add(id, { kind: 'peopleGraphic', people });
          else if (path[2] === 'buildings') add(id, { kind: 'buildingGraphic', people });
        }
      } else if (field === 'assets') {
        const index = path[FILM_INDEX_AT];
        const film = typeof index === 'number' ? map.meta.assets[index]?.id : undefined;
        const language = kind === 'subtitles' ? (path.find(isLanguage) ?? null) : null;
        if (film !== undefined) add(id, { kind: 'film', film, language });
      } else {
        const index = path[SUB_MAP_INDEX_AT];
        const subMap = typeof index === 'number' ? map.meta.subMaps[index]?.id : undefined;
        if (subMap !== undefined) add(id, { kind: 'music', subMap });
      }
      continue;
    }
    if (at.document === 'script' && path[0] === QUESTIONS_FIELD) {
      const index = path[QUESTION_INDEX_AT];
      const question = typeof index === 'number' ? scope?.script.questions?.[index] : undefined;
      if (scope !== undefined && question !== undefined)
        add(id, { kind: 'question', subMap: scope.subMap, question: question.id, label: question.label });
      continue;
    }
    if (at.document === 'script') {
      const folder = path[FOLDER_INDEX_AT];
      const index = path[RULE_INDEX_AT];
      if (scope === undefined || typeof folder !== 'number' || typeof index !== 'number') continue;
      const { folders } = scope.script;
      const rule = folders[folder]?.rules[index];
      if (rule === undefined) continue;
      const place = `${id}/${scope.subMap ?? ''}/${rule.id}`;
      const music = path[path.length - 1] === MUSIC_FIELD;
      const known = ruled.get(place);
      if (known !== undefined) {
        known.music ||= music;
        continue;
      }
      const before = folders.slice(0, folder).reduce((sum, each) => sum + each.rules.length, 0);
      const number = before + index + 1;
      const use: RuleUse = {
        kind: 'rule',
        subMap: scope.subMap,
        rule: rule.id,
        number,
        label: rule.label,
        music,
      };
      ruled.set(place, use);
      add(id, use);
      continue;
    }
    const index = path[PAGE_INDEX_AT];
    const page = typeof index === 'number' ? scope?.briefing.pages[index] : undefined;
    if (scope === undefined || page === undefined) continue;
    const language = kind === 'recording' ? (path.find(isLanguage) ?? null) : null;
    // Pictures, films and each language's recordings are counted apart.
    const place = `${scope.subMap ?? ''}/${page.id}/${kind}/${language ?? ''}`;
    if (seen.has(`${id}/${place}`)) continue;
    seen.add(`${id}/${place}`);
    const together = shown.get(place) ?? [];
    shown.set(place, together);
    const use: Placed = {
      kind: 'page',
      subMap: scope.subMap,
      page: page.id,
      label: page.label,
      language,
      at: 0,
      of: 0,
    };
    together.push(use);
    add(id, use);
  }
  for (const together of shown.values()) {
    for (const [at, use] of together.entries()) {
      use.at = at + 1;
      use.of = together.length;
    }
  }
  return uses;
}
