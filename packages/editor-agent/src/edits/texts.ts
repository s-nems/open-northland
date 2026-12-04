import { isLanguage, jsonFingerprint, type Language } from '@open-northland/data';
import type { RecordChange } from '@open-northland/editor/history';
import { type TextUse, type TextWords, withWords } from '@open-northland/editor/texts';
import {
  GOAL_FIELDS,
  LINE_TARGETS,
  type LineField,
  MAX_TEXT_CHARS,
  RESULT_FIELDS,
  type RuleId,
  type TextId,
  type TextsDocument,
} from '@open-northland/map-format';
import { etagOf } from '../script/index.js';
import { bareId } from '../session/index.js';
import { oneLine } from '../words/index.js';
import { type Batch, TEXT_PREFIX } from './batch.js';
import { isRecord } from './envelope.js';
import type { Draft, EntityHandler, OpHandler, Validation } from './handler.js';
import type { LineList } from './lines.js';
import { type JsonPath, type Problem, pathText, problem, sent } from './problems.js';
import { inUseProblem, lineRulesOf, removeNamingLines, textUsers } from './users.js';

/** The characters of each language a result or a refusal quotes. An agent design value. */
const QUOTED_CHARS = 60;

/** A text record a batch writes, new or over a stored one, and the map languages it lacks. */
export interface TextWrite {
  readonly id: TextId;
  readonly words: TextWords;
  readonly missing: readonly Language[];
  /** Where in the call an inline text was written, and whether it wrote over the record its field
   *  held. */
  readonly inline?: { readonly path: JsonPath; readonly rewrote: boolean };
}

/** Where a stored rule names a text an inline text may write over: a line (its list and stored
 *  index), or the rule's objective. */
export type TextHome =
  | { readonly kind: 'line'; readonly rule: RuleId; readonly list: LineList; readonly index: number }
  | { readonly kind: 'objective'; readonly rule: RuleId };

type WordsCheck =
  | { readonly ok: true; readonly words: TextWords; readonly missing: readonly Language[] }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/**
 * The words `value` writes over `base`, keyed by the map's languages: every key a language the map
 * is written in, every value a string of at most the format's length once trimmed, "" removing that
 * language, and the main language left holding words.
 */
export function checkedWords(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
  base: TextWords = {},
): WordsCheck {
  const languages = batch.languages();
  const main = batch.map.meta.language;
  const problems: Problem[] = [];
  let words = base;
  for (const [key, written] of Object.entries(value)) {
    const at = [...path, key];
    if (!isLanguage(key) || !languages.includes(key)) {
      const message = `got key "${key}". The map is written in ${languages.join(', ')}; ${main} is required.`;
      problems.push(problem(at, 'unknownLanguage', message));
    } else if (typeof written !== 'string') {
      const code = written === null ? 'nullValue' : 'invalidValue';
      problems.push(problem(at, code, `got ${sent(written)}. ${key} takes the words in that language.`));
    } else if (written.trim().length > MAX_TEXT_CHARS) {
      const message = `got ${written.trim().length} characters. A text holds at most ${MAX_TEXT_CHARS} in each language.`;
      problems.push(problem(at, 'tooLong', message));
    } else words = withWords(words, key, written);
  }
  if ((words[main] ?? '') === '' && !problems.some((each) => each.path?.at(-1) === main)) {
    const message = `${main} is needed: it is the map's main language. The map is written in ${languages.join(', ')}.`;
    problems.push(problem([...path, main], 'missingField', message));
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, words, missing: languages.filter((language) => words[language] === undefined) };
}

const LINE_FIELDS = { conditions: GOAL_FIELDS, actions: RESULT_FIELDS } as const;
const textField = (field: LineField): boolean => LINE_TARGETS[field.value] === 'text';

/** The strings `line`, a line of `list` as written, holds in its text fields. */
function lineTexts(list: LineList, line: unknown, kind: unknown = isRecord(line) ? line.kind : undefined) {
  if (!isRecord(line) || typeof kind !== 'string') return [];
  const fields: readonly LineField[] =
    (LINE_FIELDS[list] as Readonly<Record<string, readonly LineField[] | undefined>>)[kind] ?? [];
  return fields.filter(textField).flatMap((field) => {
    const value = line[field.name];
    return typeof value === 'string' ? [value] : [];
  });
}

/** The strings a raw op writes where a text id goes: a rule's objective and its lines' text fields,
 *  and the id of a text op. A line's `expect` describes a stored line and names nothing new. */
function opTexts(op: NonNullable<Batch['ops'][number]>): string[] {
  if (op.type === 'text') return op.op === 'create' ? [] : [op.id];
  if (op.type !== 'rule') return [];
  const lists = (holder: Readonly<Record<string, unknown>> | undefined) =>
    (['conditions', 'actions'] as const).flatMap((list) => {
      const lines = holder?.[list];
      return Array.isArray(lines) ? lines.flatMap((line) => lineTexts(list, line)) : [];
    });
  switch (op.op) {
    case 'create':
    case 'replace':
    case 'patch': {
      const objective = op.value?.objective;
      return [...(typeof objective === 'string' ? [objective] : []), ...lists(op.value)];
    }
    case 'add_lines':
      return lists(op);
    case 'set_fields':
      return lineTexts(op.list, op.set, op.expect.kind);
    case 'delete':
    case 'move':
    case 'remove_line':
    case 'add_condition':
    case 'add_task':
    case 'set_condition':
    case 'set_task':
    case 'remove_condition':
    case 'remove_task':
      return [];
  }
}

const namedByOps = new WeakMap<Batch, ReadonlySet<string>>();

/** The stored text ids the batch's ops name where a text goes, bare. */
function textsTheBatchNames(batch: Batch): ReadonlySet<string> {
  const known = namedByOps.get(batch);
  if (known !== undefined) return known;
  const named = new Set<string>();
  for (const op of batch.ops) {
    if (op === null) continue;
    for (const written of opTexts(op)) {
      const bare = bareId(batch.scope, written);
      if (bare.ok) named.add(bare.id);
    }
  }
  namedByOps.set(batch, named);
  return named;
}

const sameHome = (use: TextUse, home: TextHome): boolean =>
  home.kind === 'objective'
    ? use.kind === 'objective' && use.rule === home.rule
    : use.kind === 'line' && use.rule === home.rule && use.list === home.list && use.index === home.index;

/** Whether stored text `id` is named by `home` alone, and no op of the batch names it elsewhere: the
 *  rest of a replaced rule, another rule, a line op or a text op. */
function soleUser(batch: Batch, id: TextId, home: TextHome): boolean {
  const uses = batch.textUses().get(id) ?? [];
  const [use] = uses;
  return uses.length === 1 && use !== undefined && sameHome(use, home) && !textsTheBatchNames(batch).has(id);
}

export type InlineText =
  | { readonly ok: true; readonly write: TextWrite }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/**
 * The record an inline text `value` of a line's field writes: over the record `held` names where
 * the line at its home is that record's only user, else a new one.
 */
export function inlineText(
  value: Readonly<Record<string, unknown>>,
  path: JsonPath,
  batch: Batch,
  held?: { readonly id: TextId; readonly home: TextHome },
): InlineText {
  const checked = checkedWords(value, path, batch);
  if (!checked.ok) return checked;
  const rewrote = held !== undefined && soleUser(batch, held.id, held.home);
  const id = rewrote ? held.id : batch.newTextId();
  if (id === null)
    return { ok: false, problems: [problem(path, 'noFreeId', 'The text ids of the scope ran out.')] };
  return {
    ok: true,
    write: { id, words: checked.words, missing: checked.missing, inline: { path, rewrote } },
  };
}

/** Writes `write` into the draft's texts, or takes record `id` away for undefined words. */
function putRecord(draft: Draft, id: TextId, words: TextWords | undefined): void {
  const { [id]: _, ...rest } = draft.texts.texts;
  draft.texts = { ...draft.texts, texts: words === undefined ? rest : { ...rest, [id]: words } };
  draft.parts.add('texts');
}

/** The records `next` writes over `base`: the ones it adds, changes or takes away. */
export function recordChanges(base: TextsDocument, next: TextsDocument): Map<TextId, RecordChange> {
  const changes = new Map<TextId, RecordChange>();
  if (base === next) return changes;
  const ids = new Set([...Object.keys(base.texts), ...Object.keys(next.texts)]);
  for (const key of ids) {
    // Both documents key their records by text id.
    const id = key as TextId;
    const before = base.texts[id];
    const after = next.texts[id];
    if (before !== after) changes.set(id, { before, after });
  }
  return changes;
}

/** Puts `write` in the draft unless its record reads so already, and notes how it was written and
 *  the languages it lacks. */
export function writeText(draft: Draft, write: TextWrite): void {
  const before = draft.texts.texts[write.id];
  const same = before !== undefined && jsonFingerprint(before) === jsonFingerprint(write.words);
  if (!same) putRecord(draft, write.id, write.words);
  const change = same ? 'unchanged' : before === undefined ? 'created' : 'patched';
  draft.touched.push({ type: 'text', id: write.id, change });
  if (write.inline !== undefined) {
    const how = write.inline.rewrote
      ? `rewrote ${write.id}, which only that field used`
      : `new text ${write.id}`;
    draft.notes.push(`${pathText(write.inline.path)}: ${how}.`);
  }
  if (write.missing.length > 0) draft.notes.push(`${write.id} missing ${write.missing.join(', ')}.`);
}

const valuePath = (index: number): JsonPath => ['ops', index, 'value'];
const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

const create: OpHandler<'create'> = {
  validate(op, id, batch) {
    const path = valuePath(op.index);
    if (op.value === undefined) {
      const main = batch.map.meta.language;
      return refused(
        problem(path, 'missingField', `value is needed: the words in each map language, {"${main}": "..."}.`),
      );
    }
    const checked = checkedWords(op.value, path, batch);
    if (!checked.ok) return checked;
    // A text id carries the text prefix it was allocated with.
    const write: TextWrite = { id: id as TextId, words: checked.words, missing: checked.missing };
    return { ok: true, apply: (draft) => writeText(draft, write) };
  },
};

const patch: OpHandler<'patch'> = {
  validate(op, id, batch) {
    const textId = id as TextId;
    const checked = checkedWords(op.value, valuePath(op.index), batch, batch.documents.texts.texts[textId]);
    if (!checked.ok) return checked;
    const write: TextWrite = { id: textId, words: checked.words, missing: checked.missing };
    return { ok: true, apply: (draft) => writeText(draft, write) };
  },
};

const remove: OpHandler<'delete'> = {
  validate(op, id, batch) {
    const textId = id as TextId;
    const removeLines = op.uses === 'remove_lines';
    const path: JsonPath = ['ops', op.index, 'id'];
    batch.deferred.push(() => inUseProblem(textId, textUsers(textId, batch), removeLines, path));
    const rules = lineRulesOf(textId, batch);
    return {
      ok: true,
      apply(draft) {
        if (removeLines) removeNamingLines(draft, textId, rules);
        putRecord(draft, textId, undefined);
        draft.touched.push({ type: 'text', id: textId, change: 'deleted' });
      },
    };
  },
};

/** `pol "Witaj", eng "Hello"`: a text's words in each language, clipped. */
function wordsText(words: TextWords): string {
  return Object.entries(words)
    .flatMap(([language, written]) =>
      written === undefined ? [] : [`${language} ${JSON.stringify(oneLine(written, QUOTED_CHARS))}`],
    )
    .join(', ');
}

/** Texts: written whole by create in the map's languages, some languages by patch, deleted when
 *  nothing names them. */
export const TEXT_HANDLER: EntityHandler = {
  target: 'text',
  newId: (_op, documents) => ({ prefix: TEXT_PREFIX, taken: Object.keys(documents.texts.texts) }),
  stored: (documents) =>
    new Map(
      Object.entries(documents.texts.texts).map(([id, words]) => {
        const first = Object.values(words).find((written) => written !== undefined);
        return [id, { id, label: first === undefined ? undefined : oneLine(first, QUOTED_CHARS) }];
      }),
    ),
  etag(documents, id) {
    const words = documents.texts.texts[id as TextId];
    return words === undefined ? '' : etagOf(words);
  },
  current: (documents, id) => JSON.stringify(documents.texts.texts[id as TextId] ?? {}),
  summary(id, touches, draft, reading) {
    const words = draft.texts.texts[id as TextId];
    if (words === undefined || touches.some((touch) => touch.change === 'deleted'))
      return `${reading.qualified(id)} deleted`;
    const what = touches.some((touch) => touch.change === 'created') ? 'new' : 'changed';
    return `${reading.qualified(id)} text ${wordsText(words)} | ${what} | etag ${etagOf(words)}`;
  },
  ops: { create, patch, delete: remove },
};
