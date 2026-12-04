import type { Language, SubMapId } from '@open-northland/data';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import { missingParagraphs, type TextEdit } from '@open-northland/editor/texts';
import type { BriefingDocument, Page, PageId } from '@open-northland/map-format';
import { oneLine } from '../../words/index.js';
import type { Draft, Validation } from '../handler.js';
import type { JsonPath, Problem } from '../problems.js';

/** The characters of the words a result row quotes. An agent design value. */
const QUOTED_CHARS = 60;

export const valuePath = (index: number, ...keys: readonly (string | number)[]): JsonPath => [
  'ops',
  index,
  'value',
  ...keys,
];
export const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });
export const formOf = (page: Page): string => ('layout' in page ? 'editor page' : 'converted page');
export const quoted = (words: string): string => JSON.stringify(oneLine(words, QUOTED_CHARS));

export function pageIn(briefing: BriefingDocument, id: string): Page | undefined {
  return briefing.pages.find((page) => page.id === id);
}

/** `map` with the draft's documents in place in `scope`, which the editor's page functions read. */
export function draftContent(map: MapContent, scope: SubMapId | null, draft: Draft): MapContent {
  const next = { ...scopeOf(map, scope), script: draft.script, texts: draft.texts, briefing: draft.briefing };
  return {
    meta: map.meta,
    editor: draft.editor,
    main: scope === null ? next : map.main,
    subMaps: new Map([...map.subMaps].map(([id, each]) => [id, id === scope ? next : each])),
  };
}

/** Takes the documents an editor page edit leaves into the draft. */
export function putEdit(draft: Draft, edit: TextEdit): void {
  for (const swap of edit.swaps) {
    if (swap.document === 'briefing') draft.briefing = swap.next;
    else if (swap.document === 'script') draft.script = swap.next;
    else continue;
    for (const part of swap.parts) draft.parts.add(part);
  }
}

/** The note on a label the editor made unique among the scope's pages with ` (2)`, ` (3)`. */
export const renamedNote = (id: string, wanted: string, label: string): string =>
  `${id}: another page is labelled ${JSON.stringify(wanted)}, so this one reads ${JSON.stringify(label)}.`;

/** The labels of the other pages of `briefing`, which a page's label is made unique among. */
export const otherLabels = (briefing: BriefingDocument, id: string): Set<string> =>
  new Set(briefing.pages.filter((page) => page.id !== id).map((page) => page.label));

/** The notes on the map languages a converted page holds no words in. */
export function missingNotes(id: PageId, draft: Draft, languages: readonly Language[]): string[] {
  const page = pageIn(draft.briefing, id);
  if (page === undefined || 'layout' in page) return [];
  const missing = languages.flatMap((language) => {
    const paragraphs = missingParagraphs({ ...draft.briefing, pages: [page] }, language);
    if (paragraphs.length === 0) return [];
    const count = paragraphs.length === 1 ? '1 paragraph' : `${paragraphs.length} paragraphs`;
    return [`${language} (${count})`];
  });
  return missing.length === 0 ? [] : [`${id} missing ${missing.join(', ')}.`];
}

/** Puts `page` in the draft in place of the page `id`, or at the end for a new one. */
export function putPage(draft: Draft, page: Page): void {
  const { pages } = draft.briefing;
  const at = pages.findIndex((each) => each.id === page.id);
  const next = at < 0 ? [...pages, page] : pages.map((each, index) => (index === at ? page : each));
  draft.briefing = { ...draft.briefing, pages: next };
  draft.parts.add('texts');
  draft.parts.add('assets');
}
