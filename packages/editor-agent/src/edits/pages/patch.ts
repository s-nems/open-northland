import { isLanguage, type Language, textReadingOrder } from '@open-northland/data';
import {
  renamePage,
  setConvertedText,
  startPageTranslation,
  type TextWords,
  withWords,
} from '@open-northland/editor/texts';
import type { ConvertedBlock, Page, TextId } from '@open-northland/map-format';
import type { Batch } from '../batch.js';
import { isRecord, unknownKeys } from '../envelope.js';
import type { OpHandler } from '../handler.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';
import { checkedWords, writeText } from '../texts.js';
import { labelIn, paragraphWords, type TextField } from './blocks.js';
import {
  draftContent,
  missingNotes,
  pageIn,
  putEdit,
  quoted,
  refused,
  renamedNote,
  valuePath,
} from './draft.js';

const PATCH_KEYS = ['label', 'blocks'] as const;
const BLOCK_EDIT_KEYS = ['index', 'language', 'field', 'expect', 'words'] as const;

/** One block a patch writes words into: a text of a layout page, or a paragraph of a converted one. */
type BlockWrite =
  | {
      readonly kind: 'text';
      readonly index: number;
      readonly language: Language;
      readonly id: TextId;
      readonly was: string;
      readonly words: string;
    }
  | {
      readonly kind: 'paragraph';
      readonly index: number;
      readonly language: Language;
      readonly was: string;
      readonly words: string;
    };

/** The words block `index` of `page` holds in `language` where a patch writes, or why it holds none. */
function heldWords(
  page: Page,
  index: number,
  language: Language,
  field: TextField,
  texts: ReadonlyMap<string, TextWords>,
  path: JsonPath,
): { readonly words: string; readonly id?: TextId } | Problem {
  const name = `block ${index} of ${page.id}`;
  if ('layout' in page) {
    const block = page.layout[index];
    if (block === undefined) {
      const message = `got ${index}; ${page.id} holds ${page.layout.length} blocks, 0 to ${page.layout.length - 1}.`;
      return problem([...path, 'index'], 'noLine', message);
    }
    const id =
      block.kind === 'speech' ? block[field] : field === 'text' && 'text' in block ? block.text : undefined;
    if (id === undefined) {
      const holds =
        block.kind === 'speech' ? '' : 'text' in block ? ' Its field is text.' : ' It holds no words.';
      return problem(
        [...path, field === 'text' ? 'index' : 'field'],
        'invalidValue',
        `${name} is a ${block.kind}.${holds}`,
      );
    }
    return { id, words: texts.get(id)?.[language] ?? '' };
  }
  const blocks = page.converted[language] ?? sourceBlocks(page, language);
  const block = blocks[index];
  if (block === undefined) {
    const message = `got ${index}; ${page.id} holds ${blocks.length} blocks in ${language}, 0 to ${blocks.length - 1}.`;
    return problem([...path, 'index'], 'noLine', message);
  }
  if (block.kind !== 'paragraph')
    return problem(
      [...path, 'index'],
      'invalidValue',
      `${name} is a ${block.kind} in ${language}; only a paragraph holds words.`,
    );
  return { words: page.converted[language] === undefined ? '' : block.words };
}

/** The language a converted page lacking `language` is translated from: the one a reader of it gets. */
const sourceLanguage = (page: Page, language: Language): Language | undefined =>
  'layout' in page
    ? undefined
    : textReadingOrder(language).find((each) => (page.converted[each]?.length ?? 0) > 0);

function sourceBlocks(page: Page, language: Language): readonly ConvertedBlock[] {
  const from = sourceLanguage(page, language);
  return from === undefined || 'layout' in page ? [] : (page.converted[from] ?? []);
}

/** Each block edit of a patch, checked against the page and the words written before it. */
function blockWrites(
  raw: unknown,
  page: Page,
  path: JsonPath,
  guarded: boolean,
  batch: Batch,
):
  | { readonly ok: true; readonly writes: readonly BlockWrite[] }
  | { readonly ok: false; readonly problems: readonly Problem[] } {
  if (!Array.isArray(raw)) {
    const message = `got ${sent(raw)}. blocks takes a list of {"index", "language"?, "expect", "words"}.`;
    return { ok: false, problems: [problem(path, 'invalidValue', message)] };
  }
  const languages = batch.languages();
  const main = batch.map.meta.language;
  const texts = new Map<string, TextWords>(Object.entries(batch.documents.texts.texts));
  const paragraphs = new Map<string, string>();
  const problems: Problem[] = [];
  const writes: BlockWrite[] = [];
  for (const [at, edit] of raw.entries()) {
    const place = [...path, at];
    if (!isRecord(edit)) {
      problems.push(
        problem(
          place,
          'invalidValue',
          `got ${sent(edit)}. A block edit is {"index", "language"?, "expect", "words"}.`,
        ),
      );
      continue;
    }
    const found = unknownKeys(edit, BLOCK_EDIT_KEYS, place);
    const { index, words, expect } = edit;
    const language = edit.language ?? main;
    const field = edit.field ?? 'text';
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0)
      found.push(
        problem(
          [...place, 'index'],
          'invalidValue',
          `got ${sent(index)}. index is the block's place, from 0, as find_things lists them.`,
        ),
      );
    if (typeof language !== 'string' || !isLanguage(language) || !languages.includes(language))
      found.push(
        problem(
          [...place, 'language'],
          'unknownLanguage',
          `got ${sent(language)}. The map is written in ${languages.join(', ')}.`,
        ),
      );
    if (field !== 'text' && field !== 'speaker')
      found.push(
        problem(
          [...place, 'field'],
          'invalidValue',
          `got ${sent(field)}. field is text, or speaker for a speech.`,
        ),
      );
    if (typeof words !== 'string')
      found.push(
        problem(
          [...place, 'words'],
          words === undefined ? 'missingField' : 'invalidValue',
          `got ${sent(words)}. words takes the block's new words.`,
        ),
      );
    if (expect !== undefined && typeof expect !== 'string')
      found.push(
        problem(
          [...place, 'expect'],
          'invalidValue',
          `got ${sent(expect)}. expect takes the words the block holds now.`,
        ),
      );
    if (
      found.length > 0 ||
      typeof index !== 'number' ||
      typeof words !== 'string' ||
      !isLanguage(language) ||
      (field !== 'text' && field !== 'speaker')
    ) {
      problems.push(...found);
      continue;
    }
    const held = heldWords(page, index, language, field, texts, place);
    if ('code' in held) {
      problems.push(held);
      continue;
    }
    const key = `${index} ${language}`;
    const was = held.id === undefined ? (paragraphs.get(key) ?? held.words) : held.words;
    if (expect === undefined && !guarded) {
      const message = `expect is needed without if_match: the words block ${index} holds in ${language} now, ${quoted(was)}.`;
      problems.push(problem([...place, 'expect'], 'missingField', message));
      continue;
    }
    if (typeof expect === 'string' && expect.trim() !== was) {
      const message = `block ${index} of ${page.id} reads ${quoted(was)} in ${language}, not the words expect gives.`;
      problems.push(problem([...place, 'expect'], 'lineMismatch', message));
      continue;
    }
    if (held.id !== undefined) {
      const checked = checkedWords({ [language]: words }, place, batch, texts.get(held.id) ?? {});
      if (!checked.ok) {
        problems.push(...checked.problems.map((each) => ({ ...each, path: [...place, 'words'] })));
        continue;
      }
      texts.set(held.id, checked.words);
      writes.push({ kind: 'text', index, language, id: held.id, was, words: checked.words[language] ?? '' });
      continue;
    }
    const checked = paragraphWords(words, language, [...place, 'words'], batch);
    if (!checked.ok) {
      problems.push(checked.problem);
      continue;
    }
    paragraphs.set(key, checked.words);
    writes.push({ kind: 'paragraph', index, language, was, words: checked.words });
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, writes };
}

/** `[2] pol "Old" -> "New"`: a block edit as a result row prints it after the page's id. */
const writeRow = (write: BlockWrite): string =>
  `[${write.index}] ${write.language} ${quoted(write.was)} -> ${quoted(write.words)}`;

/** `patch`: a page's label, and the words of single blocks in single languages. */
export const PAGE_PATCH: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const page = pageIn(batch.documents.briefing, id);
    if (page === undefined) return refused(problem(['ops', op.index, 'id'], 'unknownId', `got "${id}".`));
    const path = valuePath(op.index);
    const problems = unknownKeys(op.value, PATCH_KEYS, path);
    const label = labelIn(op.value, path, false);
    if (typeof label !== 'string' && label !== undefined) problems.push(label);
    const edits =
      op.value.blocks === undefined
        ? null
        : blockWrites(op.value.blocks, page, [...path, 'blocks'], op.if_match !== undefined, batch);
    if (edits !== null && !edits.ok) problems.push(...edits.problems);
    if (
      problems.length > 0 ||
      (edits !== null && !edits.ok) ||
      (label !== undefined && typeof label !== 'string')
    )
      return refused(...problems);
    const writes = edits?.writes ?? [];
    const relabel = label;
    const pageId = page.id;
    return {
      ok: true,
      apply(draft) {
        const rows: string[] = [];
        for (const write of writes) {
          rows.push(writeRow(write));
          if (write.kind === 'text') {
            const words = withWords(draft.texts.texts[write.id] ?? {}, write.language, write.words);
            const missing = batch.languages().filter((language) => words[language] === undefined);
            writeText(draft, { id: write.id, words, missing });
            continue;
          }
          const held = pageIn(draft.briefing, pageId);
          const from = held === undefined ? undefined : sourceLanguage(held, write.language);
          if (
            held !== undefined &&
            !('layout' in held) &&
            held.converted[write.language] === undefined &&
            from !== undefined
          ) {
            const started = startPageTranslation(
              draftContent(batch.map, batch.scope, draft),
              batch.scope,
              pageId,
              write.language,
              from,
              write.language,
            );
            if (started !== null) putEdit(draft, started);
          }
          const edit = setConvertedText(
            draftContent(batch.map, batch.scope, draft),
            batch.scope,
            pageId,
            write.language,
            write.index,
            write.words,
          );
          if (edit === null || edit === 'emptyLine')
            throw new Error(`apply_edits: block ${write.index} of ${pageId} took no words`);
          putEdit(draft, edit);
        }
        if (relabel !== undefined) {
          const label = relabel;
          const was = pageIn(draft.briefing, pageId)?.label ?? '';
          putEdit(draft, renamePage(draftContent(batch.map, batch.scope, draft), batch.scope, pageId, label));
          const now = pageIn(draft.briefing, pageId)?.label ?? label;
          if (now !== was) rows.push(`label ${JSON.stringify(was)} -> ${JSON.stringify(now)}`);
          if (now !== label) draft.notes.push(renamedNote(pageId, label, now));
        }
        draft.notes.push(...missingNotes(pageId, draft, batch.languages()));
        draft.touched.push({
          type: 'page',
          id: pageId,
          change: rows.length > 0 ? 'patched' : 'unchanged',
          rows,
        });
      },
    };
  },
};
