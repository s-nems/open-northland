import type { Language } from '@open-northland/data';
import type { Page, PageId, RuleId, SubMapId, TextId } from '@open-northland/data/map-format';
import type { MapContent, MapScopeModel } from '@open-northland/editor/model';
import type { ScriptIndex } from '@open-northland/editor/rules';
import { isMissing, type MapTexts } from '@open-northland/editor/texts';

/** Where a page lives: its scope, the main map for null, and its id there. */
export interface PagePlace {
  readonly subMap: SubMapId | null;
  readonly id: PageId;
}

export const pageKey = ({ subMap, id }: PagePlace): string => `${subMap ?? ''}/${id}`;

/** A rule that shows a page, at the first line of it that does. */
export interface PageUse {
  readonly rule: RuleId;
  /** The number the author sees. */
  readonly number: number;
  readonly label: string | undefined;
  /** The rule is „Pomiń w grze”, so the game never shows the page through it. */
  readonly skipped: boolean;
  readonly list: 'conditions' | 'actions';
  readonly index: number;
}

/** A page of the map as the tab lists it. */
export interface PageRow extends PagePlace {
  readonly key: string;
  readonly page: Page;
  /** Made in the editor: its texts are records of the map's texts and it holds file slots. */
  readonly made: boolean;
  /** Each rule that shows the page, once, in run order. */
  readonly uses: readonly PageUse[];
  /** An editor page whose title or text misses the second language. */
  readonly missing: boolean;
}

/** The texts an editor page's title and body show. */
export function pageTexts(page: Page): { readonly title?: TextId; readonly body?: TextId } {
  if (!('layout' in page)) return {};
  const title = page.layout.find((block) => block.kind === 'title');
  const body = page.layout.find((block) => block.kind === 'body');
  return {
    ...(title?.kind === 'title' ? { title: title.text } : {}),
    ...(body?.kind === 'body' ? { body: body.text } : {}),
  };
}

/** The rules of `index`'s script that show `page`, each once at its first line, in run order. */
export function pageUses(index: ScriptIndex, page: PageId): PageUse[] {
  const uses: PageUse[] = [];
  for (const use of index.usesOf(page)) {
    if (use.where !== 'line' || uses.some((each) => each.rule === use.rule)) continue;
    const indexed = index.rule(use.rule);
    uses.push({
      rule: use.rule,
      number: (indexed?.run ?? 0) + 1,
      label: indexed?.rule.label,
      skipped: use.skipped,
      list: use.list,
      index: use.index,
    });
  }
  return uses;
}

/**
 * The pages of every scope, the main map's first and then each sub-map's, each in the order its
 * briefing holds them, with the rules that show it and whether it misses the second language
 * `beside` against `required`.
 */
export function pageRows(
  map: MapContent,
  texts: MapTexts,
  indexOf: (scope: MapScopeModel) => ScriptIndex,
  required: Language,
  beside: Language | null,
): PageRow[] {
  const rows: PageRow[] = [];
  for (const scope of [map.main, ...map.subMaps.values()]) {
    const index = indexOf(scope);
    const { subMap } = scope;
    for (const page of scope.briefing.pages) {
      const missing = (text: TextId | undefined): boolean => {
        if (text === undefined || beside === null) return false;
        const entry = texts.entryOf({ kind: 'record', subMap, text });
        return entry !== undefined && isMissing(entry, beside, required);
      };
      const { title, body } = pageTexts(page);
      rows.push({
        subMap,
        id: page.id,
        key: pageKey({ subMap, id: page.id }),
        page,
        made: 'layout' in page,
        uses: pageUses(index, page.id),
        missing: missing(title) || missing(body),
      });
    }
  }
  return rows;
}
