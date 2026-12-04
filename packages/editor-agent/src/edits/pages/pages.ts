import { jsonFingerprint } from '@open-northland/data';
import { deletePage } from '@open-northland/editor/texts';
import { type Page, type PageId, uniqueLabel } from '@open-northland/map-format';
import { etagOf } from '../../script/index.js';
import type { Batch } from '../batch.js';
import { unknownKeys } from '../envelope.js';
import type { Draft, EntityHandler, OpHandler, Touch } from '../handler.js';
import { type JsonPath, problem, sent } from '../problems.js';
import { type TextWrite, writeText } from '../texts.js';
import { inUseProblem, lineRulesOf, removeNamingLines, scriptUsers } from '../users.js';
import { convertedBlocks, labelIn, layoutBlocks } from './blocks.js';
import {
  draftContent,
  formOf,
  missingNotes,
  otherLabels,
  pageIn,
  putEdit,
  putPage,
  refused,
  renamedNote,
  valuePath,
} from './draft.js';
import { PAGE_PATCH } from './patch.js';

/** The prefix of a page id, as the editor allocates it. */
const PAGE_PREFIX = 'pg';

/** The keys a page value takes: a layout page's blocks or a converted page's per language. */
const VALUE_KEYS = ['id', 'label', 'layout', 'converted'] as const;

/** A page a create or replace writes whole: its label made unique, its blocks and their new texts. */
function writeWhole(
  draft: Draft,
  batch: Batch,
  page: Page,
  texts: readonly TextWrite[],
  change: 'created' | 'replaced',
): void {
  const label = uniqueLabel(page.label, otherLabels(draft.briefing, page.id));
  for (const text of texts) writeText(draft, text);
  const stored = pageIn(draft.briefing, page.id);
  const next = { ...page, label };
  const same = stored !== undefined && jsonFingerprint(stored) === jsonFingerprint(next);
  if (!same) putPage(draft, next);
  if (label !== page.label) draft.notes.push(renamedNote(page.id, page.label, label));
  draft.notes.push(...missingNotes(page.id, draft, batch.languages()));
  draft.touched.push({ type: 'page', id: page.id, change: same ? 'unchanged' : change });
}

const create: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    const value = op.value;
    if (value === undefined)
      return refused(problem(path, 'missingField', 'value is needed: {"label", "layout": [blocks]}.'));
    const problems = unknownKeys(value, ['label', 'layout'], path, (key) =>
      key === 'converted' ? 'A new page is an editor page, written as layout. ' : '',
    );
    const label = labelIn(value, path, true);
    if (typeof label !== 'string' && label !== undefined) problems.push(label);
    if (value.layout === undefined)
      problems.push(problem([...path, 'layout'], 'missingField', 'layout is needed: the blocks top down.'));
    const blocks = value.layout === undefined ? null : layoutBlocks(value.layout, [...path, 'layout'], batch);
    if (blocks !== null && !blocks.ok) problems.push(...blocks.problems);
    if (problems.length > 0 || blocks === null || !blocks.ok || typeof label !== 'string')
      return refused(...problems);
    // A page id carries the page prefix it was allocated with.
    const page: Page = { id: id as PageId, label, layout: [...blocks.blocks] };
    batch.pages.set(page.id, page);
    return { ok: true, apply: (draft) => writeWhole(draft, batch, page, blocks.texts, 'created') };
  },
};

const replace: OpHandler<'replace'> = {
  validate(op, id, batch) {
    const stored = pageIn(batch.documents.briefing, id);
    const path = valuePath(op.index);
    if (stored === undefined) return refused(problem(['ops', op.index, 'id'], 'unknownId', `got "${id}".`));
    const value = op.value;
    const form = 'layout' in stored ? 'layout' : 'converted';
    const problems = unknownKeys(value, VALUE_KEYS, path);
    const other = form === 'layout' ? 'converted' : 'layout';
    if (value[other] !== undefined) {
      const message = `${id} is ${formOf(stored) === 'editor page' ? 'an editor page' : 'a converted page'}; a replace keeps its form, so write ${form}.`;
      problems.push(problem([...path, other], 'invalidValue', message));
    }
    if (value.id !== undefined && value.id !== id)
      problems.push(
        problem(
          [...path, 'id'],
          'invalidValue',
          `got ${sent(value.id)}. The value's id must be the op's id, ${id}.`,
        ),
      );
    const label = labelIn(value, path, true);
    if (typeof label !== 'string' && label !== undefined) problems.push(label);
    if (value[form] === undefined)
      problems.push(
        problem(
          [...path, form],
          'missingField',
          `${form} is needed: the page's blocks as find_things prints them.`,
        ),
      );
    const pageId = stored.id;
    if (form === 'layout') {
      const blocks =
        value.layout === undefined ? null : layoutBlocks(value.layout, [...path, 'layout'], batch);
      if (blocks !== null && !blocks.ok) problems.push(...blocks.problems);
      if (problems.length > 0 || blocks === null || !blocks.ok || typeof label !== 'string')
        return refused(...problems);
      const page: Page = { id: pageId, label, layout: [...blocks.blocks] };
      batch.pages.set(page.id, page);
      return { ok: true, apply: (draft) => writeWhole(draft, batch, page, blocks.texts, 'replaced') };
    }
    const blocks =
      value.converted === undefined ? null : convertedBlocks(value.converted, [...path, 'converted'], batch);
    if (blocks !== null && !blocks.ok) problems.push(...blocks.problems);
    if (problems.length > 0 || blocks === null || !blocks.ok || typeof label !== 'string')
      return refused(...problems);
    const page: Page = { id: pageId, label, converted: blocks.converted };
    batch.pages.set(page.id, page);
    return { ok: true, apply: (draft) => writeWhole(draft, batch, page, [], 'replaced') };
  },
};

const remove: OpHandler<'delete'> = {
  validate(op, id, batch) {
    const removeLines = op.uses === 'remove_lines';
    const path: JsonPath = ['ops', op.index, 'id'];
    batch.deferred.push(() => inUseProblem(id, scriptUsers(id, batch), removeLines, path));
    const rules = lineRulesOf(id, batch);
    // A stored page's id is a page id.
    const pageId = id as PageId;
    return {
      ok: true,
      apply(draft) {
        if (removeLines) removeNamingLines(draft, id, rules);
        putEdit(draft, deletePage(draftContent(batch.map, batch.scope, draft), batch.scope, pageId));
        draft.touched.push({ type: 'page', id, change: 'deleted' });
      },
    };
  },
};

/** `title t5, body t6, picture`: the blocks of a page, a layout page's texts by id. */
function blocksText(page: Page): string {
  if (!('layout' in page)) {
    const counts = Object.entries(page.converted).map(
      ([language, blocks]) => `${blocks?.length ?? 0} in ${language}`,
    );
    return `blocks ${counts.join(', ')}`;
  }
  return page.layout
    .map((block) => {
      const named =
        block.kind === 'speech'
          ? ` ${block.speaker}: ${block.text}`
          : 'text' in block
            ? ` ${block.text}`
            : '';
      return `${block.kind}${named}`;
    })
    .join(', ');
}

function pageSummary(
  id: string,
  touches: readonly Touch[],
  draft: Draft,
  qualified: (id: string) => string,
): string {
  const name = qualified(id);
  const page = pageIn(draft.briefing, id);
  if (page === undefined || touches.some((touch) => touch.change === 'deleted')) return `${name} deleted`;
  const etag = etagOf(page);
  const rows = touches.flatMap((touch) => touch.rows ?? []);
  if (!touches.some((touch) => touch.change === 'created' || touch.change === 'replaced') && rows.length > 0)
    return `${rows.map((row) => `${name} ${row}`).join('\n')} | etag ${etag}`;
  const what = touches.some((touch) => touch.change === 'created') ? 'new' : 'replaced';
  return `${name} page ${JSON.stringify(page.label)} (${formOf(page)}): ${blocksText(page)} | ${what} | etag ${etag}`;
}

/** Briefing pages: an editor page made or replaced whole, a converted one replaced in its own form, the
 *  words of single blocks and the label patched, deleted while no rule shows it. */
export const PAGE_HANDLER: EntityHandler = {
  target: 'page',
  newId: (_op, documents) => ({
    prefix: PAGE_PREFIX,
    taken: () => documents.briefing.pages.map((page) => page.id),
  }),
  stored: (documents) =>
    new Map(documents.briefing.pages.map((page) => [page.id, { id: page.id, label: page.label }])),
  etag(documents, id) {
    const page = pageIn(documents.briefing, id);
    return page === undefined ? '' : etagOf(page);
  },
  current: (documents, id) => JSON.stringify(pageIn(documents.briefing, id) ?? {}),
  summary: (id, touches, draft, reading) => pageSummary(id, touches, draft, reading.qualified),
  ops: { create, replace, patch: PAGE_PATCH, delete: remove },
};
