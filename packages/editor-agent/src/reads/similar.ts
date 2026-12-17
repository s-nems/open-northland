import { referentIn } from '@open-northland/editor/rules';
import { LINE_TARGETS, type LineField, type Rule, SEAT_VALUES } from '@open-northland/map-format';
import type { RuleReading } from '../script/index.js';
import { KIND_FIELDS } from './rule-filters.js';

/** How many distinct differences a row names; the rest are counted. An agent design value. */
export const MAX_DIFFERENCES = 8;
const ARROW = '->';

/** The fields of a rule's own that a copy may set otherwise, in the order the JSON prints them. */
const HEADER_FIELDS = [
  'label',
  'seats',
  'active',
  'visible',
  'objective',
  'objectiveCounter',
  'objectiveCountdown',
  'objectiveSeat',
  'skip',
  'require',
  'repeat',
] as const;
/** A rule's objective and the counter it prints read as a line's text and counter fields, so each
 *  prints as an id. */
const HEADER_REFERENCES: Readonly<Record<string, LineField>> = {
  objective: { name: 'objective', value: 'text', into: [] },
  objectiveCounter: { name: 'objectiveCounter', value: 'counter', into: [] },
};

/** A rule's shape: its line kinds in order, conditions and actions apart. */
const shapeOf = (rule: Rule): string =>
  `${rule.conditions.map((line) => line.kind).join(',')}|${rule.actions.map((line) => line.kind).join(',')}`;

/** Whether `rule` holds the same sequence of condition kinds and of action kinds as `like`. */
export const sameShape = (rule: Rule, like: Rule): boolean => shapeOf(rule) === shapeOf(like);

/** Whether a field's value is an id, which its prefix names without the field's name. */
function namesThing(field: LineField | undefined, value: unknown): value is string {
  if (field === undefined || typeof value !== 'string' || SEAT_VALUES.has(field.value)) return false;
  return referentIn(field, value) !== undefined;
}

/** A value as a difference names it: an id qualified (a sub-map's id is the whole map's), anything
 *  else as its JSON. */
export function valueText(value: unknown, field: LineField | undefined, reading: RuleReading): string {
  if (value === undefined) return 'none';
  if (!namesThing(field, value)) return JSON.stringify(value);
  return field !== undefined && LINE_TARGETS[field.value] === 'subMap' ? value : reading.qualified(value);
}

/** `name from->to`, or `from->to` for ids, which say what they are. */
function differenceOf(
  name: string,
  field: LineField | undefined,
  from: unknown,
  to: unknown,
  reading: RuleReading,
): string {
  const pair = `${valueText(from, field, reading)}${ARROW}${valueText(to, field, reading)}`;
  return namesThing(field, from) && namesThing(field, to) ? pair : `${name} ${pair}`;
}

/** Every value `other` holds otherwise than `base`, a rule of the same shape, each distinct change once
 *  in the order of the JSON. */
function differences(base: Rule, other: Rule, reading: RuleReading): readonly string[] {
  const found = new Set<string>();
  const own: Readonly<Record<string, unknown>> = base;
  const theirs: Readonly<Record<string, unknown>> = other;
  for (const name of HEADER_FIELDS) {
    if (JSON.stringify(own[name]) !== JSON.stringify(theirs[name]))
      found.add(differenceOf(name, HEADER_REFERENCES[name], own[name], theirs[name], reading));
  }
  const pairs = [
    ...base.conditions.map((line, at) => [line, other.conditions[at]] as const),
    ...base.actions.map((line, at) => [line, other.actions[at]] as const),
  ];
  for (const [mine, copy] of pairs) {
    if (copy === undefined) continue;
    const fields = KIND_FIELDS.get(mine.kind) ?? [];
    const left: Readonly<Record<string, unknown>> = mine;
    const right: Readonly<Record<string, unknown>> = copy;
    const names = new Set([...Object.keys(left), ...Object.keys(right)].filter((name) => name !== 'kind'));
    for (const name of names) {
      if (JSON.stringify(left[name]) === JSON.stringify(right[name])) continue;
      const field = fields.find((each) => each.name === name);
      found.add(differenceOf(name, field, left[name], right[name], reading));
    }
  }
  return [...found];
}

/** `r140 "label": seat 6->7, tr0->tr6, p7->p30 (+2)`: what `other` sets otherwise than `base`. */
export function differenceText(base: Rule, other: Rule, reading: RuleReading): string {
  const found = differences(base, other, reading);
  if (found.length === 0) return 'the same values';
  const shown = found.slice(0, MAX_DIFFERENCES).join(', ');
  const rest = found.length - MAX_DIFFERENCES;
  return rest > 0 ? `${shown} (+${rest})` : shown;
}
