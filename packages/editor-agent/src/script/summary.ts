import type { SubMapId } from '@open-northland/data';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import {
  dividerTitle,
  GAP,
  referentIn,
  ruleSentence,
  type ScriptIndex,
  type Sentence,
  type SentenceContext,
  type SentencePart,
  type SlotLine,
  scriptIndex,
  sentenceText,
} from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  fieldOf,
  GOAL_FIELDS,
  LINE_TARGETS,
  type LineField,
  NAMED_FORMS,
  numberSourceOf,
  RESULT_FIELDS,
  type Rule,
  SEAT_VALUES,
  storedIn,
} from '@open-northland/map-format';
import type { AgentPorts } from '../ports/index.js';
import { qualifiedId } from '../session/index.js';
import { type AgentRepeat, foldedRepeat } from './agent-rule.js';
import { playedFile } from './files.js';
import { agentNames, englishPlural } from './names.js';
import { ruleTrigger, triggerText } from './trigger.js';
import { agentVocabulary, unnamedBitsText } from './vocabulary.js';
import { coversWholeMap, WHOLE_MAP } from './whole-map.js';

/** What the sentences of one scope's rules are written with, made once per call. */
export interface RuleReading {
  readonly context: SentenceContext;
  readonly index: ScriptIndex;
  /** An id of the scope as a response prints it. */
  qualified(id: string): string;
  /** Whether the place `id` covers the whole scope, as converted maps store it. */
  coversWholeMap(id: string): boolean;
}

export function ruleReading(
  ports: Pick<AgentPorts, 'words' | 'content'>,
  map: MapContent,
  scope: SubMapId | null,
): RuleReading {
  const documents = scopeOf(map, scope);
  const index = scriptIndex(documents);
  const context: SentenceContext = {
    vocabulary: agentVocabulary(ports.words.vocabulary),
    names: agentNames(map, scope, index, ports.content.people),
    plural: englishPlural,
    checkSeconds: ports.content.checkSeconds,
  };
  return {
    context,
    index,
    qualified: (id) => qualifiedId(map, scope, id),
    coversWholeMap(id) {
      const place = context.names.place(id);
      return place !== undefined && coversWholeMap(place, documents);
    },
  };
}

/** A place's text where it covers the whole scope: its label, or its node, and that it covers all. */
export function wholeMapPlace(text: string, id: string, reading: RuleReading): string {
  const place = reading.context.names.place(id);
  if (place === undefined || place.kind === 'route' || !reading.coversWholeMap(id)) return text;
  return place.label === undefined ? `${place.hx}, ${place.hy} (${WHOLE_MAP})` : `${text} (${WHOLE_MAP})`;
}

type HeldLine = SlotLine & { readonly fields: readonly LineField[] };

function lineOf(rule: Rule, list: 'conditions' | 'actions', index: number): HeldLine | undefined {
  if (list === 'conditions') {
    const line = rule.conditions[index];
    return line === undefined ? undefined : { list, line, fields: GOAL_FIELDS[line.kind] };
  }
  const line = rule.actions[index];
  return line === undefined ? undefined : { list, line, fields: RESULT_FIELDS[line.kind] };
}

const NUMBERS = /-?\d+(?:\.\d+)?/g;

/** The fields that hold a set of traits by name, which a sentence words otherwise than the JSON. */
const MASK_VALUES: ReadonlySet<string> = new Set([
  'personTraits',
  'animalTraits',
  'chestContents',
  'buildingTrait',
]);

/** A slot's text with the id of what its field names after it, a file's asset id among them, and the
 *  stored value after a text that does not hold it as written: an info line or a level counted from
 *  one, a density as a percent, a sound by its name, traits by their words, a named form ("wild",
 *  "untaggedPeople") by the number the game keeps for it. Seconds read as minutes keep their unit. A
 *  sub-map's id belongs to the whole map; a seat reads as its number, and a thing named by its id alone
 *  as that id qualified. */
function withId(text: string, name: string, held: HeldLine, reading: RuleReading): string {
  const field = fieldOf(held.line, name);
  if (field === undefined) return text;
  const stored = storedIn(held.line, name);
  // The words of a number read from the map, whose own fields stand as slots of their own.
  if (numberSourceOf(stored) !== undefined) return text;
  const numbers: readonly string[] = text.match(NUMBERS) ?? [];
  const raw = `${text} (${JSON.stringify(name)}: ${JSON.stringify(stored)})`;
  if (MASK_VALUES.has(field.value)) return Array.isArray(stored) && stored.length === 0 ? text : raw;
  if (typeof stored === 'number')
    return field.value === 'seconds' || numbers.includes(String(stored)) ? text : raw;
  const named = typeof stored === 'string' && (NAMED_FORMS.has(stored) || SEAT_VALUES.has(field.value));
  if (named) return numbers.length === 0 ? text : raw;
  const file = playedFile(field, stored);
  if (file !== undefined) return text === file.id ? text : `${text} (${file.id})`;
  const referent = referentIn(field, stored);
  if (typeof referent !== 'string') return text;
  const target = LINE_TARGETS[field.value];
  const id = target === 'subMap' ? referent : reading.qualified(referent);
  const shown = target === 'place' ? wholeMapPlace(text, referent, reading) : text;
  return text === referent ? id : `${shown} (${id})`;
}

/** `part` of `rule`'s sentence with ids, `held` the line it stands in. */
function partWithIds(part: SentencePart, rule: Rule, reading: RuleReading, held?: HeldLine): SentencePart {
  switch (part.kind) {
    case 'text':
      return part;
    case 'line':
      return { ...part, parts: withIds(part.parts, rule, reading, lineOf(rule, part.list, part.index)) };
    case 'optional':
      return { ...part, parts: withIds(part.parts, rule, reading, held) };
    case 'slot':
      return held === undefined || part.text === null
        ? part
        : { ...part, text: withId(part.text, part.field, held, reading) };
  }
}

const withIds = (parts: Sentence, rule: Rule, reading: RuleReading, held?: HeldLine): Sentence =>
  parts.map((part) => partWithIds(part, rule, reading, held));

/** An action line of a sentence as a template, its slots `{field}`, and the text of each slot. */
interface LineShape {
  readonly part: SentencePart;
  readonly template: string;
  readonly fields: readonly string[];
  readonly values: readonly string[];
  /** Its index in the rule's actions, as the JSON of read_script detail "full" holds them. */
  readonly index: number;
}

function shapeOf(part: SentencePart, kind: string, index: number): LineShape {
  let template = `${kind}:`;
  const fields: string[] = [];
  const values: string[] = [];
  const walk = (each: SentencePart): void => {
    switch (each.kind) {
      case 'text':
        template += each.text;
        return;
      case 'slot': {
        const [field = each.field] = each.field.split('.');
        template += `{${field}}`;
        fields.push(field);
        values.push(each.text ?? GAP);
        return;
      }
      case 'optional':
        if (each.shown) for (const inner of each.parts) walk(inner);
        return;
      case 'line':
        for (const inner of each.parts) walk(inner);
        return;
    }
  };
  walk(part);
  return { part, template, fields, values, index };
}

/** A run of identical lines shorter than this reads in full; one of lines differing in some slots too.
 *  Agent design values: a count saves room from the second copy, a list of values from the third. */
const MIN_IDENTICAL_RUN = 2;
const MIN_VARIED_RUN = 3;
/** The most slots in which the lines of a run may differ and still read as one. */
const MAX_VARYING_FIELDS = 2;
const VALUE_JOINER = ' | ';

/** `shapes`, lines of one template, as one text, or null where they read better one by one. */
function runText(shapes: readonly LineShape[]): string | null {
  const [first] = shapes;
  if (first === undefined || shapes.length < MIN_IDENTICAL_RUN) return null;
  const varying = first.values.flatMap((value, at) =>
    shapes.some((shape) => shape.values[at] !== value) ? [at] : [],
  );
  const last = shapes[shapes.length - 1]?.index ?? first.index;
  const count = `actions[${first.index}..${last}]: ${shapes.length} × `;
  if (varying.length === 0) return `${count}${sentenceText([first.part])}`;
  if (shapes.length < MIN_VARIED_RUN || varying.length > MAX_VARYING_FIELDS) return null;
  let slot = 0;
  const kept = new Set(varying);
  const template = first.template.slice(first.template.indexOf(':') + 1).replace(/\{[^}]*\}/g, (whole) => {
    const at = slot++;
    return kept.has(at) ? whole : (first.values[at] ?? whole);
  });
  const named = varying.map((at) => `{${first.fields[at] ?? ''}}`).join(VALUE_JOINER);
  const listed = shapes.map((shape) => varying.map((at) => shape.values[at]).join(VALUE_JOINER)).join('; ');
  return `${count}${template} (${named}: ${listed})`;
}

/**
 * `sentence` with each run of action lines joined by `joiner` that share a kind and read alike written
 * once: identical lines as `16 × line`, lines differing in a slot or two as one line with those slots
 * `{field}` and the values each line gives. The rule's JSON stays exact.
 */
function collapsedRuns(sentence: Sentence, rule: Rule, joiner: string): Sentence {
  const out: SentencePart[] = [];
  let run: LineShape[] = [];
  const flush = (): void => {
    const items: SentencePart[] = [];
    let at = 0;
    while (at < run.length) {
      const head = run[at];
      if (head === undefined) break;
      let end = at + 1;
      while (end < run.length && run[end]?.template === head.template) end++;
      const group = run.slice(at, end);
      const text = runText(group);
      if (text === null) items.push(...group.map((shape) => shape.part));
      else items.push({ kind: 'text', text });
      at = end;
    }
    for (const [index, part] of items.entries()) {
      if (index > 0) out.push({ kind: 'text', text: joiner });
      out.push(part);
    }
    run = [];
  };
  for (const [at, part] of sentence.entries()) {
    if (part.kind === 'line' && part.list === 'actions') {
      const kind = rule.actions[part.index]?.kind ?? '';
      run.push(shapeOf(part, kind, part.index));
      continue;
    }
    const joins = part.kind === 'text' && part.text === joiner;
    const next = sentence[at + 1];
    if (joins && run.length > 0 && next?.kind === 'line' && next.list === 'actions') continue;
    flush();
    out.push(part);
  }
  flush();
  return out;
}

/** What a rule with conditions and no actions does, in its sentence's place of the actions. */
const NO_ACTIONS = 'nothing (it has no actions yet)';
const NOTHING: ActionLine = { kind: 'nothing' };

/** Whether `rule` is a divider between rules, as the editor draws it. */
const isDivider = (rule: Rule, reading: RuleReading): boolean =>
  dividerTitle(rule, reading.index.situation(rule.id)) !== undefined;

/** The editor's sentence of `rule`; one with conditions and no actions, but a divider, keeps its
 *  conditions, which the editor's own sentence drops. */
function sentenceOf(rule: Rule, reading: RuleReading): Sentence {
  const situation = reading.index.situation(rule.id);
  if (rule.actions.length > 0 || rule.conditions.length === 0 || isDivider(rule, reading))
    return ruleSentence(rule, situation, reading.context);
  return ruleSentence({ ...rule, actions: [NOTHING] }, situation, reading.context).map((part) =>
    part.kind === 'line' && part.list === 'actions' ? { kind: 'text', text: NO_ACTIONS } : part,
  );
}

/** The editor's sentence of `rule` with the id of each thing it names after the thing's name, runs of
 *  alike action lines written once. */
export function ruleSentenceText(rule: Rule, reading: RuleReading): string {
  const joiner = reading.context.vocabulary.joiners.next;
  return unnamedBitsText(
    sentenceText(collapsedRuns(withIds(sentenceOf(rule, reading), rule, reading), rule, joiner)),
  );
}

/** The sentence of `held` alone, as its line reads in `rule`, with the ids of the things it names. */
export function lineSentenceText(rule: Rule, held: SlotLine, reading: RuleReading): string {
  const lone: Rule =
    held.list === 'conditions'
      ? { ...rule, conditions: [held.line], actions: [] }
      : { ...rule, conditions: [], actions: [held.line] };
  const part = withIds(sentenceOf(lone, reading), lone, reading).find((each) => each.kind === 'line');
  return part?.kind === 'line' ? unnamedBitsText(sentenceText(part.parts)) : held.line.kind;
}

function repeatWords(repeat: AgentRepeat): readonly string[] {
  if (repeat === false) return [];
  if (repeat === true) return ['repeat'];
  return 'every' in repeat ? [`repeat ${repeat.every}s`] : ['repeat', `pause ${repeat.pause}s`];
}

/** The state of `rule` named as the keys of its JSON; `quoted` adds its objective's words. */
function stateText(rule: Rule, reading: RuleReading, quoted: boolean): string {
  const state = [rule.active === true ? 'on' : 'off'];
  if (rule.seats !== undefined) state.push(`seats ${JSON.stringify(rule.seats)}`);
  // Only a rule with an objective is listed, so only its visibility tells the agent something.
  if (rule.visible === true) state.push('visible');
  else if (rule.objective !== undefined) state.push('hidden');
  if (rule.objective !== undefined) {
    const words = quoted ? reading.context.names.text(rule.objective) : undefined;
    const text = words === undefined ? '' : ` ${JSON.stringify(words)}`;
    state.push(`objective ${reading.qualified(rule.objective)}${text}`);
  }
  if (rule.objectiveCounter !== undefined)
    state.push(`objectiveCounter ${reading.qualified(rule.objectiveCounter)}`);
  if (rule.objectiveCountdown !== undefined)
    state.push(`objectiveCountdown ${rule.objectiveCountdown.seconds}s`);
  if (rule.objectiveSeat !== undefined) state.push(`objectiveSeat ${rule.objectiveSeat}`);
  if (rule.skip === true) state.push('skip');
  state.push(...repeatWords(foldedRepeat(rule).repeat));
  return `[${state.join(', ')}]`;
}

const labelText = (rule: Rule): string => (rule.label === undefined ? '' : ` ${JSON.stringify(rule.label)}`);

const LINE_BREAKS = /\s*[\r\n]+\s*/g;

/** `rule` on one line: `r12 [on, repeat 300s] "label": sentence`, its state words named as the keys
 *  of its JSON and its objective quoted in the map's main language. */
export function ruleSummary(rule: Rule, reading: RuleReading): string {
  const sentence = ruleSentenceText(rule, reading).replace(LINE_BREAKS, ' ');
  return `${reading.qualified(rule.id)} ${stateText(rule, reading, true)}${labelText(rule)}: ${sentence}`;
}

/** `spawnPeople ×16, showInfoText`: the kinds of `lines`, each once with its count, in first order. */
function kindsText(lines: readonly (ConditionLine | ActionLine)[]): string {
  const counts = new Map<string, number>();
  for (const { kind } of lines) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  return [...counts].map(([kind, count]) => (count === 1 ? kind : `${kind} ×${count}`)).join(', ');
}

/** The opening of a rule template, lower case: `At the start of the game: {actions}` reads `at the start
 *  of the game`. */
const openingOf = (template: string): string => {
  const [opening = template] = template.split(':');
  return `${opening.charAt(0).toLowerCase()}${opening.slice(1)}`;
};

/** How a rule's conditions open its labels line: its trigger, or nothing where it fires at once and
 *  holds no condition the agent reads. */
function whenText(rule: Rule, reading: RuleReading): string {
  const trigger = ruleTrigger(rule, reading.index.situation(rule.id));
  if (trigger.kind === 'atOnce' && foldedRepeat(rule).conditions.length === 0) return '';
  const { atStart, onSwitch } = reading.context.vocabulary.rule;
  const openings = { atStart: openingOf(atStart), onSwitch: openingOf(onSwitch) };
  return `${triggerText(trigger, openings, kindsText)} -> `;
}

/** `rule` as its labels line: `r3 [off] "label": when tributePaid -> spawnPeople ×16, showInfoText`,
 *  the kinds of its conditions, the pacing folded into its state, and of its actions. */
export function ruleLabels(rule: Rule, reading: RuleReading): string {
  if (isDivider(rule, reading))
    return `${reading.qualified(rule.id)} ${stateText(rule, reading, false)}${labelText(rule)}: divider`;
  const when = whenText(rule, reading);
  const does = rule.actions.length === 0 ? 'nothing' : kindsText(rule.actions);
  return `${reading.qualified(rule.id)} ${stateText(rule, reading, false)}${labelText(rule)}: ${when}${does}`;
}
