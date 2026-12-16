import { isLanguage, type Language } from '@open-northland/data';
import {
  type AssetKind,
  assetKindOf,
  ConvertedBlock,
  MAX_TEXT_CHARS,
  PageBlock,
  type PageView,
  TextId,
} from '@open-northland/map-format';
import type { z } from 'zod';
import { VALUE_TEXTS } from '../../catalogue/values.js';
import { nearestWords } from '../../words/index.js';
import type { Batch } from '../batch.js';
import { isRecord } from '../envelope.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';
import { labelProblem } from '../rule-value.js';
import { inlineText, type TextWrite } from '../texts.js';

/** The line ends a page stores as `\n`, and a line holding no more than spaces inside a paragraph. */
const LINE_END = /\r\n?/gu;
const EMPTY_LINE_WITHIN = /\n[^\S\n]*\n/u;

/** The fields of a layout block that name a text, which a write may fill with words. */
export const TEXT_FIELDS = ['text', 'speaker'] as const;
export type TextField = (typeof TEXT_FIELDS)[number];

/** The value at `path` within `value`, for a refusal to quote. */
function valueAt(value: unknown, path: readonly (string | number)[]): unknown {
  let held = value;
  for (const key of path) {
    if (Array.isArray(held) && typeof key === 'number') held = held[key];
    else if (isRecord(held)) held = held[String(key)];
    else return undefined;
  }
  return held;
}

/** The format's refusals of a block as problems at their place in the call. */
function schemaProblems(error: z.ZodError, raw: unknown, path: JsonPath): Problem[] {
  return error.issues.map((issue) => {
    const keys = issue.path.filter((key): key is string | number => typeof key !== 'symbol');
    const message = `got ${sent(valueAt(raw, keys))}: ${issue.message.replace(/\.$/u, '')}.`;
    return problem([...path, ...keys], 'invalidValue', message);
  });
}

/** The kinds `schema`, a union keyed by kind, takes. */
const KINDS = {
  layout: ['title', 'body', 'signature', 'speech', 'picture', 'film', 'voice', 'blank', 'view'],
  converted: ['paragraph', 'blank', 'picture', 'voice', 'lookAt', 'lookAtGroup', 'views'],
} as const;

function kindProblem(raw: Readonly<Record<string, unknown>>, kinds: readonly string[], path: JsonPath) {
  if (typeof raw.kind === 'string' && kinds.includes(raw.kind)) return null;
  return problem(
    [...path, 'kind'],
    'unknownKind',
    `got ${sent(raw.kind)}. A block is of kind ${kinds.join(', ')}.`,
  );
}

type BlocksCheck<Block> =
  | { readonly ok: true; readonly blocks: readonly Block[]; readonly texts: readonly TextWrite[] }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** The text a block's text field names: a text id or $name of the scope, or the words of a new text. */
function textIn(
  value: unknown,
  path: JsonPath,
  batch: Batch,
):
  | { readonly ok: true; readonly id: unknown; readonly write?: TextWrite }
  | { readonly ok: false; readonly problems: readonly Problem[] } {
  if (isRecord(value)) {
    const inline = inlineText(value, path, batch);
    return inline.ok ? { ok: true, id: inline.write.id, write: inline.write } : inline;
  }
  if (typeof value !== 'string') return { ok: true, id: value };
  const named = batch.resolve(value, 'text', path);
  if (!named.ok) return { ok: false, problems: [named.problem] };
  const found = TextId.safeParse(named.id).success
    ? batch.missing(named.id, 'text', path)
    : problem(
        path,
        'invalidValue',
        `got ${sent(value)}. ${path.at(-1)} takes ${VALUE_TEXTS.text}, or a $name.`,
      );
  return found === null ? { ok: true, id: named.id } : { ok: false, problems: [found] };
}

/** The group kinds the game's view moves to for a block that looks at a group. */
const LOOKED_AT: ReadonlySet<string> = new Set(['people', 'vehicles', 'buildings']);

/** Why the group a view or a look shows is not one the page may name: a person's view takes a people
 *  group, a look at a group one of people, vehicles or buildings. */
function groupProblem(id: string, looked: boolean, path: JsonPath, batch: Batch): Problem | null {
  if (!looked) return batch.missing(id, 'people', path, 'people');
  const found = batch.missing(id, 'people', path);
  if (found !== null) return found;
  const kind = batch.things('people').get(id)?.kind;
  if (kind === undefined || LOOKED_AT.has(kind)) return null;
  return problem(
    path,
    'wrongKind',
    `got "${id}", a ${kind} group; the view moves to people, vehicles or buildings.`,
  );
}

const viewProblem = (shows: PageView | { readonly kind: 'empty' }, path: JsonPath, batch: Batch) =>
  shows.kind === 'person' || shows.kind === 'portrait'
    ? groupProblem(shows.group, false, [...path, 'group'], batch)
    : null;

/** Why an asset a block names is not a file of the map of the kind it takes, with the nearest ones. */
function assetProblem(id: string, kind: AssetKind, path: JsonPath, batch: Batch): Problem | null {
  const fitting = batch.map.meta.assets
    .filter((asset) => assetKindOf(asset.type) === kind)
    .map((asset) => asset.id);
  if (fitting.includes(id)) return null;
  const hint =
    fitting.length === 0
      ? `The map has no ${kind} file.`
      : `Nearest ${kind} files: ${nearestWords(id, fitting).join(', ')}.`;
  return problem(path, 'unknownId', `got "${id}". ${hint}`);
}

/** The problems of the groups and files a layout block names, as the format checks a page's
 *  references. */
function layoutReferences(block: PageBlock, at: JsonPath, batch: Batch): Problem[] {
  switch (block.kind) {
    case 'view':
      return [viewProblem(block.shows, [...at, 'shows'], batch)].filter((each) => each !== null);
    case 'picture':
    case 'film':
      return [assetProblem(block.asset, block.kind, [...at, 'asset'], batch)].filter((each) => each !== null);
    case 'voice':
      return Object.entries(block.assets).flatMap(([language, id]) => {
        const found =
          id === undefined ? null : assetProblem(id, 'recording', [...at, 'assets', language], batch);
        return found === null ? [] : [found];
      });
    default:
      return [];
  }
}

/** The problems of the groups and files a converted block names. */
function convertedReferences(block: ConvertedBlock, at: JsonPath, batch: Batch): Problem[] {
  const found: (Problem | null)[] = [];
  if (block.kind === 'lookAtGroup') found.push(groupProblem(block.group, true, [...at, 'group'], batch));
  if (block.kind === 'views')
    for (const [viewAt, shows] of block.views.entries())
      found.push(viewProblem(shows, [...at, 'views', viewAt], batch));
  if (block.kind === 'picture') found.push(assetProblem(block.asset, 'picture', [...at, 'asset'], batch));
  if (block.kind === 'voice' && block.asset !== undefined)
    found.push(assetProblem(block.asset, 'recording', [...at, 'asset'], batch));
  return found.filter((each) => each !== null);
}

/** The blocks of a layout page as written, each text field a text id, a $name or the words of a new
 *  text in the map's languages. */
export function layoutBlocks(raw: unknown, path: JsonPath, batch: Batch): BlocksCheck<PageBlock> {
  if (!Array.isArray(raw))
    return {
      ok: false,
      problems: [problem(path, 'invalidValue', `got ${sent(raw)}. layout takes a list of blocks.`)],
    };
  const problems: Problem[] = [];
  const blocks: PageBlock[] = [];
  const texts: TextWrite[] = [];
  for (const [index, written] of raw.entries()) {
    const at = [...path, index];
    if (!isRecord(written)) {
      problems.push(problem(at, 'invalidValue', `got ${sent(written)}. A block is {"kind", fields}.`));
      continue;
    }
    const kind = kindProblem(written, KINDS.layout, at);
    if (kind !== null) {
      problems.push(kind);
      continue;
    }
    const block: Record<string, unknown> = { ...written };
    const refused = new Set<string>();
    for (const field of TEXT_FIELDS) {
      const value = written[field];
      if (value === undefined) continue;
      const filled = textIn(value, [...at, field], batch);
      if (!filled.ok) {
        problems.push(...filled.problems);
        refused.add(field);
        continue;
      }
      block[field] = filled.id;
      if (filled.write !== undefined) texts.push(filled.write);
    }
    const parsed = PageBlock.safeParse(block);
    if (parsed.success) {
      blocks.push(parsed.data);
      problems.push(...layoutReferences(parsed.data, at, batch));
    } else {
      const own = schemaProblems(parsed.error, written, at);
      problems.push(...own.filter((found) => !refused.has(String(found.path?.[at.length]))));
    }
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, blocks, texts };
}

/** Why `words`, a paragraph's words in `language`, cannot be stored, or the words as the page keeps them. */
export function paragraphWords(
  words: string,
  language: Language,
  path: JsonPath,
  batch: Batch,
): { readonly ok: true; readonly words: string } | { readonly ok: false; readonly problem: Problem } {
  const typed = words.replace(LINE_END, '\n').trim();
  if (typed.length > MAX_TEXT_CHARS) {
    const message = `got ${typed.length} characters. A paragraph holds at most ${MAX_TEXT_CHARS} in each language.`;
    return { ok: false, problem: problem(path, 'tooLong', message) };
  }
  if (EMPTY_LINE_WITHIN.test(typed)) {
    const message =
      'got an empty line inside the words. One paragraph is one block: write two blocks for two paragraphs.';
    return { ok: false, problem: problem(path, 'emptyLine', message) };
  }
  if (typed === '' && language === batch.map.meta.language) {
    const message = `got no words in ${language}, the map's main language, which every paragraph holds.`;
    return { ok: false, problem: problem(path, 'invalidValue', message) };
  }
  return { ok: true, words: typed };
}

/** The blocks of a converted page in each language as written: the map's languages only, its main one
 *  among them, each paragraph checked as the editor keeps it. */
export function convertedBlocks(
  raw: unknown,
  path: JsonPath,
  batch: Batch,
):
  | { readonly ok: true; readonly converted: Partial<Record<Language, ConvertedBlock[]>> }
  | { readonly ok: false; readonly problems: readonly Problem[] } {
  if (!isRecord(raw)) {
    const message = `got ${sent(raw)}. converted takes the blocks in each language, {"${batch.map.meta.language}": [...]}.`;
    return { ok: false, problems: [problem(path, 'invalidValue', message)] };
  }
  const languages = batch.languages();
  const main = batch.map.meta.language;
  const problems: Problem[] = [];
  const converted: Partial<Record<Language, ConvertedBlock[]>> = {};
  for (const [key, list] of Object.entries(raw)) {
    const at = [...path, key];
    if (!isLanguage(key) || !languages.includes(key)) {
      const message = `got key "${key}". The map is written in ${languages.join(', ')}; ${main} is required.`;
      problems.push(problem(at, 'unknownLanguage', message));
      continue;
    }
    if (!Array.isArray(list)) {
      problems.push(problem(at, 'invalidValue', `got ${sent(list)}. ${key} takes a list of blocks.`));
      continue;
    }
    const blocks: ConvertedBlock[] = [];
    for (const [index, written] of list.entries()) {
      const place = [...at, index];
      const kind = isRecord(written) ? kindProblem(written, KINDS.converted, place) : null;
      if (kind !== null) {
        problems.push(kind);
        continue;
      }
      const words = isRecord(written) && typeof written.words === 'string' ? written.words : undefined;
      const checked = words === undefined ? null : paragraphWords(words, key, [...place, 'words'], batch);
      if (checked !== null && !checked.ok) {
        problems.push(checked.problem);
        continue;
      }
      const block = checked === null || !isRecord(written) ? written : { ...written, words: checked.words };
      const parsed = ConvertedBlock.safeParse(block);
      if (parsed.success) {
        blocks.push(parsed.data);
        problems.push(...convertedReferences(parsed.data, place, batch));
      } else problems.push(...schemaProblems(parsed.error, written, place));
    }
    converted[key] = blocks;
  }
  if (!(main in raw) && !problems.some((each) => each.path?.at(-1) === main)) {
    const message = `${main} is needed: it is the map's main language. The map is written in ${languages.join(', ')}.`;
    problems.push(problem([...path, main], 'missingField', message));
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, converted };
}

/** The label a page value writes: a string of 1 up to a label's length. */
export function labelIn(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  needed: boolean,
): string | Problem | undefined {
  const label = value.label;
  const at = [...path, 'label'];
  if (label === undefined)
    return needed
      ? problem(at, 'missingField', 'label is needed: the name the author and the rules see the page by.')
      : undefined;
  if (typeof label !== 'string' || label.trim() === '')
    return problem(
      at,
      'invalidValue',
      `got ${sent(label)}. A page always has a label: a string of 1 or more characters.`,
    );
  return labelProblem(label.trim(), at) ?? label.trim();
}
