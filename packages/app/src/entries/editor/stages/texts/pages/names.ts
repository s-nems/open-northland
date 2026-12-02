import type { BriefingDocument, Group, Page } from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import type { ScriptIndex } from '@open-northland/editor/rules';
import { hasMadeUpLabel } from '@open-northland/editor/texts';
import { formatMessage } from '../../../../../i18n/index.js';
import { placeText } from '../row-words.js';
import { type PagePlace, type PageRow, type PageUse, pageTextIds, pageUses } from './rows.js';
import type { PagesTabDeps } from './tab.js';

export interface PageNamesDeps extends Pick<PagesTabDeps, 'words' | 'model' | 'texts' | 'beside'> {
  readonly indexOf: (scope: MapScopeModel) => ScriptIndex;
}

export interface PageNames {
  useText(use: PageUse): string;
  /** What tells a page whose label the conversion made up from the others: the first of the rules
   *  `uses` that show it; null for a page that needs none or that no rule shows. */
  shownWhere(briefing: BriefingDocument, page: Page, uses: readonly PageUse[]): string | null;
  nameOf(place: PagePlace): string;
  /** What a search finds page `row` by: its name, the rules that show it, and its words in the
   *  required language and the second one. */
  searchText(row: PageRow): string;
  /** A group as the sheet names it: „„Bjarni””, or its number without a name. */
  groupName(group: Group): string;
}

export function pageNames(deps: PageNamesDeps): PageNames {
  const { words, model, texts } = deps;
  const own = words.texts.pages;

  function ruleText(use: PageUse): string {
    const where = { kind: 'rule', rule: use.rule, number: use.number, label: use.label } as const;
    return placeText(where, null, model, words.texts);
  }

  function shownWhere(briefing: BriefingDocument, page: Page, uses: readonly PageUse[]): string | null {
    const [first, ...others] = uses;
    if (first === undefined || !hasMadeUpLabel(briefing, page)) return null;
    return formatMessage(others.length === 0 ? own.usedBy : own.usedByMore, { rule: ruleText(first) });
  }

  return {
    useText(use) {
      const rule = ruleText(use);
      return use.skipped ? `${rule}${words.texts.map.metaJoiner}${words.texts.table.skipped}` : rule;
    },
    shownWhere,
    nameOf({ subMap, id }) {
      const scope = subMap === null ? model.main : model.subMaps.get(subMap);
      const held = scope?.briefing.pages.find((each) => each.id === id);
      if (scope === undefined || held === undefined) return '';
      const where = shownWhere(scope.briefing, held, pageUses(deps.indexOf(scope), id));
      const name = where === null ? held.label : formatMessage(own.named, { label: held.label, where });
      // A sub-map's page may bear the label of a page of the main map.
      if (subMap === null) return name;
      const title = placeText({ kind: 'subMap', subMap }, null, model, words.texts);
      return formatMessage(words.texts.where.scoped, { subMap: title, where: name });
    },
    searchText(row) {
      const shown = [model.meta.language, deps.beside()].filter((language) => language !== null);
      const { page } = row;
      const words =
        'converted' in page
          ? shown.flatMap((language) =>
              (page.converted[language] ?? []).flatMap((block) =>
                block.kind === 'paragraph' ? [block.words] : [],
              ),
            )
          : pageTextIds(page).flatMap((text) => {
              const held = texts.entryOf({ kind: 'record', subMap: row.subMap, text })?.words ?? {};
              return shown.flatMap((language) => held[language] ?? []);
            });
      return [page.label, ...row.uses.map(ruleText), ...words].join('\n');
    },
    groupName(group) {
      const { values } = words.rules.vocabulary;
      return group.label === undefined
        ? formatMessage(values.numbered, { number: group.number })
        : formatMessage(values.quoted, { text: group.label });
    },
  };
}
