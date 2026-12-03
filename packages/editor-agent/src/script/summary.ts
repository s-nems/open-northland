import type { SubMapId } from '@open-northland/data';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import {
  referentIn,
  ruleSentence,
  type ScriptIndex,
  type Sentence,
  type SentenceContext,
  type SentencePart,
  scriptIndex,
  sentenceText,
} from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  LINE_TARGETS,
  type LineField,
  RESULT_FIELDS,
  type Rule,
  storedIn,
} from '@open-northland/map-format';
import type { AgentPorts } from '../ports/index.js';
import { qualifiedId } from '../session/index.js';
import { type AgentRepeat, foldedRepeat } from './agent-rule.js';
import { agentNames, englishPlural } from './names.js';

/** What the sentences of one scope's rules are written with, made once per call. */
export interface RuleReading {
  readonly context: SentenceContext;
  readonly index: ScriptIndex;
  /** An id of the scope as a response prints it. */
  qualified(id: string): string;
}

export function ruleReading(
  ports: Pick<AgentPorts, 'words' | 'content'>,
  map: MapContent,
  scope: SubMapId | null,
): RuleReading {
  const index = scriptIndex(scopeOf(map, scope));
  const context: SentenceContext = {
    vocabulary: ports.words.vocabulary,
    names: agentNames(map, scope, index),
    plural: englishPlural,
    checkSeconds: ports.content.checkSeconds,
  };
  return { context, index, qualified: (id) => qualifiedId(map, scope, id) };
}

interface HeldLine {
  readonly line: ConditionLine | ActionLine;
  readonly fields: readonly LineField[];
}

function lineOf(rule: Rule, list: 'conditions' | 'actions', index: number): HeldLine | undefined {
  if (list === 'conditions') {
    const line = rule.conditions[index];
    return line === undefined ? undefined : { line, fields: GOAL_FIELDS[line.kind] };
  }
  const line = rule.actions[index];
  return line === undefined ? undefined : { line, fields: RESULT_FIELDS[line.kind] };
}

/** A slot's text with the id of what its field names after it. A sub-map's id belongs to the whole
 *  map; a seat reads as its number, and a thing the map lacks as its id, already. */
function withId(text: string, name: string, { line, fields }: HeldLine, reading: RuleReading): string {
  const field = fields.find((candidate) => candidate.name === name);
  if (field === undefined) return text;
  const referent = referentIn(field, storedIn(line, field));
  if (typeof referent !== 'string' || text === referent) return text;
  const id = LINE_TARGETS[field.value] === 'subMap' ? referent : reading.qualified(referent);
  return `${text} (${id})`;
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

/** The editor's sentence of `rule` with the id of each thing it names after the thing's name. */
export function ruleSentenceText(rule: Rule, reading: RuleReading): string {
  const sentence = ruleSentence(rule, reading.index.situation(rule.id), reading.context);
  return sentenceText(withIds(sentence, rule, reading));
}

function repeatWords(repeat: AgentRepeat): readonly string[] {
  if (repeat === false) return [];
  if (repeat === true) return ['repeat'];
  return 'every' in repeat ? [`repeat ${repeat.every}s`] : ['repeat', `pause ${repeat.pause}s`];
}

const LINE_BREAKS = /\s*[\r\n]+\s*/g;

/** `rule` on one line: `r12 [on, repeat 300s] "label": sentence`, its state words named as the keys
 *  of its JSON. */
export function ruleSummary(rule: Rule, reading: RuleReading): string {
  const state = [rule.active === true ? 'on' : 'off'];
  if (rule.visible === true) state.push('visible');
  if (rule.objective !== undefined) state.push(`objective ${reading.qualified(rule.objective)}`);
  if (rule.skip === true) state.push('skip');
  state.push(...repeatWords(foldedRepeat(rule).repeat));
  const label = rule.label === undefined ? '' : ` ${JSON.stringify(rule.label)}`;
  const sentence = ruleSentenceText(rule, reading).replace(LINE_BREAKS, ' ');
  return `${reading.qualified(rule.id)} [${state.join(', ')}]${label}: ${sentence}`;
}
