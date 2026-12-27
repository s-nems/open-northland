import type { Figure as PersonFigure, PersonIdentity } from '@open-northland/data';
import {
  type ActionLine,
  type ConditionLine,
  fieldOf,
  GOAL_FIELDS,
  innerField,
  type LineField,
  type NumberSource,
  numberSourceOf,
  RESULT_FIELDS,
  storedIn,
} from '@open-northland/map-format';
import {
  type CatalogueEntry,
  failsAskingNone,
  isNegated,
  type Neutral,
  SEAT_FIELD,
  SEAT_TRIBE,
  SHORTCUT_ROWS,
  type Shortcut,
} from '../catalogue.js';
import { lineSeatTribe, shownSlot, shownValue } from '../figure-slots.js';
import { goalRow, type RowView, resultRow } from '../rows.js';
import { blankGoal, blankResult } from '../script/blank.js';
import { negatedCondition } from '../script/lines.js';
import { entryWrites } from '../script/shortcuts.js';
import { isBuildingPart, readInWords } from '../slots.js';
import { compose, type Sentence, type SentencePart } from './sentence.js';
import { parseTemplate, type Token, withoutAsides } from './template.js';
import {
  counterValueText,
  duration,
  figureText,
  identityText,
  namedValues,
  questionAnswerText,
  type SentenceContext,
  slotText,
} from './values.js';
import type { CountForms } from './vocabulary.js';

type TypedLine = ConditionLine | ActionLine;
/** The field that names the graphic of a chest whose contents a line names. */
const CHEST_OBJECT_FIELD = 'object';

/** A template as one language's vocabulary writes it: one text, its plural forms, or its readings. */
export type TemplateEntry = string | CountForms | { readonly [reading: string]: string | CountForms };

/** How `timePassed` reads by its role in a rule; without one it reads the time since the rule was
 *  switched on. */
export type TimeReading = 'afterStart' | 'every' | 'pause';

export function isCountForms(entry: TemplateEntry | undefined): entry is CountForms {
  return typeof entry === 'object' && typeof entry.one === 'string' && typeof entry.many === 'string';
}

/** The text a line reads in: its reading, then the plural form of its counted field; an unfilled count
 *  reads in the many form. */
function templateFor(entry: TemplateEntry, { row, line, context }: Rendering): string {
  const form =
    row.readings === undefined ? entry : readingOf(entry, row.readings.pick(line, context.names), line.kind);
  if (typeof form === 'string') return form;
  if (row.counted === undefined || !isCountForms(form)) throw new Error(`${line.kind} reads one form`);
  const figure = row.figures?.[row.counted]?.(line);
  const count = figure?.kind === 'count' ? figure.count : storedIn(line, row.counted);
  return typeof count === 'number' ? context.plural(count, form) : form.many;
}

function readingOf(entry: TemplateEntry, reading: string, kind: string): string | CountForms {
  const form = typeof entry === 'string' || isCountForms(entry) ? undefined : entry[reading];
  if (form === undefined) throw new Error(`${kind} has no reading ${reading}`);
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
  if (Array.isArray(neutral)) return Array.isArray(value) && value.length === 0;
  if (neutral !== SEAT_TRIBE) return value === neutral;
  const seat = storedIn(line, SEAT_FIELD);
  // A line without its seat yet has no tribe to tell apart from the seat's.
  if (value === null) return seat === null;
  return typeof seat === 'number' && context.names.seatTribe(seat) === value;
}

/** What slot `name` of the line holds: a field's own value, or what the line shows beside its fields. */
function heldIn(name: string, { line, fields, context }: Rendering): unknown {
  const shown = shownSlot(fields, name);
  return shown === undefined ? storedIn(line, name) : shownValue(line, shown, context.names);
}

function slotPart(name: string, rendering: Rendering): SentencePart {
  const { line, fields, row, context } = rendering;
  const shown = shownSlot(fields, name);
  if (shown !== undefined) {
    const value = shownValue(line, shown, context.names);
    return { kind: 'slot', field: name, text: value === null ? null : context.names.content('tribe', value) };
  }
  const field = fields.find((candidate) => candidate.name === name);
  if (field !== undefined) {
    const value = storedIn(line, name);
    if (value === null || value === undefined) return { kind: 'slot', field: name, text: null };
    const own = lineSeatTribe(line, context.names);
    // A schema-checked figure or identity field holds one.
    if (field.value === 'figure')
      return { kind: 'slot', field: name, text: figureText(value as PersonFigure, own, context) };
    if (field.value === 'identity')
      return { kind: 'slot', field: name, text: identityText(value as PersonIdentity, own, context) };
    if (field.value === 'counterValue' && typeof value === 'number') {
      const text = counterValueText(value, namedValues(line, name, context.names), context);
      return { kind: 'slot', field: name, text };
    }
    if (field.value === 'questionAnswer' && typeof value === 'number')
      return { kind: 'slot', field: name, text: questionAnswerText(value, line, context) };
    const object = storedIn(line, CHEST_OBJECT_FIELD);
    const style = { fromOne: row.fromOne?.includes(name) === true };
    // A schema-checked field holds a value of its kind.
    const filled = value as string | number | object;
    const beside = { object: typeof object === 'string' ? object : null };
    const text = slotText(field, filled, beside, style, context);
    return { kind: 'slot', field: name, text };
  }
  const figure = row.figures?.[name]?.(line);
  if (figure === undefined) throw new Error(`${line.kind} has no field ${name}`);
  if (figure.kind === 'count') return { kind: 'text', text: String(figure.count) };
  if (figure.kind === 'implied') return { kind: 'slot', field: name, text: String(figure.count) };
  const text = figure.seconds === null ? null : duration(figure.seconds, context);
  return { kind: 'slot', field: figure.field, text };
}

/** Source `source` of field `name` as the words its kind reads in: the field's own slot where they name
 *  the kind, then a slot for each field of the source, by its path. */
function sourceParts(name: string, source: NumberSource, context: SentenceContext): SentencePart[] {
  const words = context.vocabulary.sources[source.kind];
  return parseTemplate(words.reads).map((token): SentencePart => {
    if (token.kind === 'text') return { kind: 'text', text: token.text };
    if (token.name === SOURCE_SLOT) return { kind: 'slot', field: name, text: words.as };
    const field = fieldOf(source, token.name);
    if (field === undefined) throw new Error(`${source.kind} has no field ${token.name}`);
    const value = storedIn(source, field);
    // A schema-checked field holds a value of its kind.
    const text =
      value === null || value === undefined
        ? null
        : slotText(field, value as string | number, NOTHING_BESIDE, PLAIN_STYLE, context);
    return { kind: 'slot', field: innerField(name, token.name), text };
  });
}

/** The placeholder of a source's words its field's own slot stands at. */
export const SOURCE_SLOT = 'source';
const NOTHING_BESIDE = { object: null } as const;
const PLAIN_STYLE = { fromOne: false } as const;

function partsOf(token: Token, rendering: Rendering): readonly SentencePart[] {
  switch (token.kind) {
    case 'text':
      return [{ kind: 'text', text: token.text }];
    case 'slot': {
      const source = numberSourceOf(storedIn(rendering.line, token.name));
      return source === undefined
        ? [slotPart(token.name, rendering)]
        : sourceParts(token.name, source, rendering.context);
    }
    case 'optional': {
      const neutral = rendering.row.optional?.[token.name];
      const shown = !hides(neutral, heldIn(token.name, rendering), rendering);
      const parts = token.tokens.flatMap((inner) => partsOf(inner, rendering));
      return [{ kind: 'optional', field: token.name, shown, parts }];
    }
  }
}

function render(template: string, rendering: Rendering): Sentence {
  const tokens = parseTemplate(template);
  const read = rendering.context.brief === true ? withoutAsides(tokens) : tokens;
  return [...read.flatMap((token) => partsOf(token, rendering)), ...hiddenGaps(tokens, rendering)];
}

/** A gap for each unfilled field the line's reading leaves out, as the seat of goods laid on the ground:
 *  the game refuses the line until it is filled. */
function hiddenGaps(tokens: readonly Token[], { line, fields }: Rendering): readonly SentencePart[] {
  const named = new Set(tokens.flatMap((token) => (token.kind === 'text' ? [] : [token.name])));
  return fields
    .filter((field) => !named.has(field.name) && !readInWords(field) && !isBuildingPart(field))
    .filter((field) => storedIn(line, field) === null)
    .flatMap((field): SentencePart[] => [
      { kind: 'text', text: ' ' },
      { kind: 'slot', field: field.name, text: null },
    ]);
}

function goalRendering(line: ConditionLine, context: SentenceContext): Rendering {
  return { line, fields: GOAL_FIELDS[line.kind], row: goalRow(line.kind), context };
}

function resultRendering(line: ActionLine, context: SentenceContext): Rendering {
  return { line, fields: RESULT_FIELDS[line.kind], row: resultRow(line.kind), context };
}

/**
 * A condition as a sentence; `reading` gives `timePassed` its role in its rule. A condition that says
 * `not` reads in its kind's words as failing, or behind words that deny it.
 */
export function goalSentence(line: ConditionLine, context: SentenceContext, reading?: TimeReading): Sentence {
  if (line.not !== true) return heldSentence(line, context, reading);
  const held = negatedCondition(line, false);
  return (
    failedSentence(held, context, reading) ??
    compose(context.vocabulary.rule.notCondition, { condition: heldSentence(held, context, reading) })
  );
}

/** A condition as its kind's words say it holds. */
function heldSentence(line: ConditionLine, context: SentenceContext, reading?: TimeReading): Sentence {
  const rendering = goalRendering(line, context);
  const template =
    line.kind === 'timePassed' && reading !== undefined
      ? context.vocabulary.time[reading]
      : templateFor(context.vocabulary.goals[line.kind], rendering);
  return render(template, rendering);
}

/**
 * Condition `line` read as failing, for the one condition of a rule that requires none: its kind's
 * words as failing, or a time of play not yet passed; null for a kind or a time's role without them,
 * or a goods condition asking for none that can still fail, which the rule reads behind words that
 * deny it. A condition that says `not` fails where its kind's words hold, so it reads in them.
 */
export function negatedGoalSentence(
  line: ConditionLine,
  context: SentenceContext,
  reading?: TimeReading,
): Sentence | null {
  if (line.not === true) return heldSentence(negatedCondition(line, false), context, reading);
  return failedSentence(line, context, reading);
}

/** {@link negatedGoalSentence} of a condition that holds where its kind's words say. */
function failedSentence(
  line: ConditionLine,
  context: SentenceContext,
  reading?: TimeReading,
): Sentence | null {
  const rendering = goalRendering(line, context);
  if (line.kind === 'timePassed' && reading !== undefined)
    return reading === 'afterStart' ? render(context.vocabulary.time.notYet, rendering) : null;
  if (!isNegated(line.kind) || failsAskingNone(line)) return null;
  return render(templateFor(context.vocabulary.negated[line.kind], rendering), rendering);
}

/** An action as a sentence. */
export function resultSentence(line: ActionLine, context: SentenceContext): Sentence {
  const rendering = resultRendering(line, context);
  return render(templateFor(context.vocabulary.results[line.kind], rendering), rendering);
}

/** Two lines a shortcut writes, read as one sentence from the fields of the first. */
export function shortcutSentence(shortcut: Shortcut, line: ActionLine, context: SentenceContext): Sentence {
  const { first } = SHORTCUT_ROWS[shortcut];
  if (line.kind !== first) throw new Error(`${shortcut} reads a ${first} line, not ${line.kind}`);
  return render(context.vocabulary.shortcuts[shortcut], resultRendering(line, context));
}

/** A picker entry as the sentence of what it writes ({@link entryWrites}), its gaps unfilled. */
export function entrySentence(entry: CatalogueEntry, context: SentenceContext): Sentence {
  const writes = entryWrites(entry);
  switch (writes.writes) {
    case 'condition':
      return goalSentence(blankGoal(writes.kind), context);
    case 'action':
      return resultSentence(blankResult(writes.kind), context);
    case 'shortcut': {
      const { first } = SHORTCUT_ROWS[writes.shortcut];
      return shortcutSentence(writes.shortcut, blankResult(first), context);
    }
  }
}
