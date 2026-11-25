import {
  GOAL_FIELDS,
  type GoalLine,
  type LineField,
  RESULT_FIELDS,
  type ResultLine,
  type TypedGoal,
  type TypedResult,
} from '@open-northland/data/map-format';
import {
  type CatalogueEntry,
  type Figure,
  GOAL_ROWS,
  type GoalOp,
  type Neutral,
  RESULT_ROWS,
  type ResultOp,
  SEAT_TRIBE,
  SHORTCUT_ROWS,
  type Shortcut,
} from '../catalogue.js';
import type { Sentence, SentencePart } from './sentence.js';
import { parseTemplate, type Token } from './template.js';
import { duration, type SentenceContext, slotText } from './values.js';
import type { CountForms } from './vocabulary.js';

type TypedLine = TypedGoal | TypedResult;

/** A catalogue row as the renderer reads it; a row is only ever read with a line of its own opcode. */
export interface RowView {
  readonly counted?: string;
  readonly optional?: Readonly<Record<string, Neutral>>;
  readonly readings?: { readonly names: readonly string[]; pick(line: TypedLine): string };
  readonly figures?: Readonly<Record<string, (line: TypedLine) => Figure>>;
  readonly fromOne?: readonly string[];
  readonly animalMasks?: readonly string[];
  readonly sizes?: readonly string[];
}

/** A template as one language's vocabulary writes it: one text, its plural forms, or its readings. */
export type TemplateEntry = string | CountForms | { readonly [reading: string]: string | CountForms };

/** How `TimeGone` reads by its role in a rule; without one it reads the time since the rule was
 *  switched on. */
export type TimeReading = 'afterStart' | 'every' | 'pause';

export const goalRow = (op: GoalOp) => GOAL_ROWS[op] as RowView;
export const resultRow = (op: ResultOp) => RESULT_ROWS[op] as RowView;

function fieldOf(line: TypedLine, name: string): unknown {
  // A typed line is a plain record of its fields.
  return (line as unknown as Readonly<Record<string, unknown>>)[name];
}

export function isCountForms(entry: TemplateEntry | undefined): entry is CountForms {
  return typeof entry === 'object' && typeof entry.one === 'string' && typeof entry.many === 'string';
}

/** The text a line reads in: its reading, then the plural form of its counted field; an unfilled count
 *  reads in the many form. */
function templateFor(entry: TemplateEntry, { row, line, context }: Rendering): string {
  const form = row.readings === undefined ? entry : readingOf(entry, row.readings.pick(line), line.op);
  if (typeof form === 'string') return form;
  if (row.counted === undefined || !isCountForms(form)) throw new Error(`${line.op} reads one form`);
  const figure = row.figures?.[row.counted]?.(line);
  const count = figure?.kind === 'count' ? figure.count : fieldOf(line, row.counted);
  return typeof count === 'number' ? context.plural(count, form) : form.many;
}

function readingOf(entry: TemplateEntry, reading: string, op: string): string | CountForms {
  const form = typeof entry === 'string' || isCountForms(entry) ? undefined : entry[reading];
  if (form === undefined) throw new Error(`${op} has no reading ${reading}`);
  return form;
}

/** A line on its way into a sentence: its fields, its catalogue row and the words to name it with. */
interface Rendering {
  readonly line: TypedLine;
  readonly fields: readonly LineField[];
  readonly row: RowView;
  readonly context: SentenceContext;
}

function hides(neutral: Neutral | undefined, value: unknown, { line, context }: Rendering): boolean {
  if (neutral !== SEAT_TRIBE) return value === neutral;
  const seat = fieldOf(line, 'player');
  // A line without its seat yet has no tribe to tell apart from the seat's.
  if (value === null) return seat === null;
  return typeof seat === 'number' && context.names.seatTribe(seat) === value;
}

function slotPart(name: string, rendering: Rendering): SentencePart {
  const { line, fields, row, context } = rendering;
  const field = fields.find((candidate) => candidate.name === name);
  if (field !== undefined) {
    const value = fieldOf(line, name);
    if (value === null || value === undefined) return { kind: 'slot', field: name, text: null };
    const level = fieldOf(line, 'level');
    const style = {
      fromOne: row.fromOne?.includes(name) === true,
      animalMask: row.animalMasks?.includes(name) === true,
      size: row.sizes?.includes(name) === true,
    };
    // A schema-checked field holds a value of its kind.
    const filled = value as string | number | object;
    const text = slotText(field, filled, typeof level === 'number' ? level : null, style, context);
    return { kind: 'slot', field: name, text };
  }
  const figure = row.figures?.[name]?.(line);
  if (figure === undefined) throw new Error(`${line.op} has no field ${name}`);
  if (figure.kind === 'count') return { kind: 'text', text: String(figure.count) };
  const text = figure.seconds === null ? null : duration(figure.seconds, context);
  return { kind: 'slot', field: figure.field, text };
}

function partOf(token: Token, rendering: Rendering): SentencePart {
  switch (token.kind) {
    case 'text':
      return { kind: 'text', text: token.text };
    case 'slot':
      return slotPart(token.name, rendering);
    case 'optional': {
      const neutral = rendering.row.optional?.[token.name];
      const shown = !hides(neutral, fieldOf(rendering.line, token.name), rendering);
      const parts = token.tokens.map((inner) => partOf(inner, rendering));
      return { kind: 'optional', field: token.name, shown, parts };
    }
  }
}

function render(template: string, rendering: Rendering): Sentence {
  return parseTemplate(template).map((token) => partOf(token, rendering));
}

const rawSentence = (tokens: readonly string[]): Sentence => [{ kind: 'text', text: tokens.join(' ') }];

function goalRendering(line: TypedGoal, context: SentenceContext): Rendering {
  return { line, fields: GOAL_FIELDS[line.op], row: goalRow(line.op), context };
}

function resultRendering(line: TypedResult, context: SentenceContext): Rendering {
  return { line, fields: RESULT_FIELDS[line.op], row: resultRow(line.op), context };
}

/** A condition as a sentence; `reading` gives `TimeGone` its role in its rule. */
export function goalSentence(line: GoalLine, context: SentenceContext, reading?: TimeReading): Sentence {
  if (line.op === 'raw') return rawSentence(line.tokens);
  const rendering = goalRendering(line, context);
  const template =
    line.op === 'TimeGone' && reading !== undefined
      ? context.vocabulary.time[reading]
      : templateFor(context.vocabulary.goals[line.op], rendering);
  return render(template, rendering);
}

/** An action as a sentence. */
export function resultSentence(line: ResultLine, context: SentenceContext): Sentence {
  if (line.op === 'raw') return rawSentence(line.tokens);
  const rendering = resultRendering(line, context);
  return render(templateFor(context.vocabulary.results[line.op], rendering), rendering);
}

/** Two lines a shortcut writes, read as one sentence from the fields of the first. */
export function shortcutSentence(shortcut: Shortcut, line: TypedResult, context: SentenceContext): Sentence {
  const { first } = SHORTCUT_ROWS[shortcut];
  if (line.op !== first) throw new Error(`${shortcut} reads a ${first} line, not ${line.op}`);
  return render(context.vocabulary.shortcuts[shortcut], resultRendering(line, context));
}

/** A new line of `op`: required fields unfilled, optional ones at rest (a seat's tribe waits for the
 *  seat). */
function blankLine<Line extends TypedLine>(op: Line['op'], fields: readonly LineField[], row: RowView): Line {
  const values = fields.map(({ name }) => {
    const neutral = row.optional?.[name];
    return [name, neutral === undefined || neutral === SEAT_TRIBE ? null : neutral] as const;
  });
  // Every field of the opcode is present, so the record is that opcode's line.
  return { op, ...Object.fromEntries(values) } as unknown as Line;
}

/** A picker entry as the sentence of a new line, its gaps unfilled. */
export function entrySentence(entry: CatalogueEntry, context: SentenceContext): Sentence {
  switch (entry.table) {
    case 'goals':
      return goalSentence(blankLine<TypedGoal>(entry.op, GOAL_FIELDS[entry.op], goalRow(entry.op)), context);
    case 'results':
      return resultSentence(
        blankLine<TypedResult>(entry.op, RESULT_FIELDS[entry.op], resultRow(entry.op)),
        context,
      );
    case 'shortcuts': {
      const { first } = SHORTCUT_ROWS[entry.op];
      return shortcutSentence(
        entry.op,
        blankLine<TypedResult>(first, RESULT_FIELDS[first], resultRow(first)),
        context,
      );
    }
  }
}
