import { Amount, INT32_MAX, MAP_PLAYER_SLOTS, SEAT_MAX, Seat } from '@open-northland/data';
import {
  type ActionLine,
  type ConditionLine,
  type CounterRef,
  type FolderId,
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  RULE_REQUIREMENTS,
  type Rule,
  type RuleId,
  RuleSeat,
  type TextId,
  THIS_SEAT,
} from '@open-northland/map-format';
import { z } from 'zod';
import { type AgentRule, foldedFirst, type ReadBack, unfoldRule, type WrittenRule } from '../script/index.js';
import type { Batch } from './batch.js';
import { isRecord, unknownKeys } from './envelope.js';
import { checkLine, type LineList } from './lines.js';
import { type JsonPath, type Problem, problem, sent } from './problems.js';
import { inlineText, type TextWrite } from './texts.js';

/** How an op writes a rule: whole and new, whole over a stored one, or some header fields of one. */
export type RuleMode = 'create' | 'replace' | 'patch';

/** What a text field takes, which a refusal of one names. */
/** The shortcut a refusal of a line's text field names. */
export const TEXT_SHORTCUT = 'or create a text op with "as": "$name" and pass that $name';
/** What a rule's objective takes. */
const TEXT_TAKES = `a text id "t<n>", the words {"<language>": "..."}, ${TEXT_SHORTCUT}`;

/** The seats a rule runs for, each once; none runs it once. */
const RuleSeats = z
  .array(Seat)
  .max(MAP_PLAYER_SLOTS)
  .refine((seats) => new Set(seats).size === seats.length);

const RuleValue = z.object({
  id: z.string().optional(),
  label: z.string().nullable().optional(),
  folder: z.string().optional(),
  seats: RuleSeats.nullable().optional(),
  active: z.boolean().optional(),
  visible: z.boolean().optional(),
  objective: z
    .union([z.string(), z.record(z.string(), z.unknown())])
    .nullable()
    .optional(),
  objectiveCounter: z.string().nullable().optional(),
  objectiveCountdown: z.strictObject({ seconds: Amount }).nullable().optional(),
  objectiveSeat: RuleSeat.nullable().optional(),
  skip: z.boolean().optional(),
  require: z.enum(RULE_REQUIREMENTS).optional(),
  repeat: z
    .union([z.boolean(), z.strictObject({ every: z.number() }), z.strictObject({ pause: z.number() })])
    .optional(),
  conditions: z.array(z.unknown()).max(MAX_LIST_ENTRIES).optional(),
  actions: z.array(z.unknown()).max(MAX_LIST_ENTRIES).optional(),
});
type RuleKey = keyof typeof RuleValue.shape;

const KEY_TEXTS: Readonly<Record<RuleKey, string>> = {
  id: "the rule's own id",
  label: `the author's name for the rule, 1..${MAX_LABEL_CHARS} characters; omit it for none`,
  folder: 'a folder id "f<n>", or the $name of a folder this batch creates',
  seats: `the seats 0..${SEAT_MAX} the rule runs for, each once, a run of its own for each; [] for a rule that runs once`,
  active: 'true or false: on at the start',
  visible: 'true or false: listed among the mission objectives',
  objective: `the text the objective is listed by: ${TEXT_TAKES}`,
  objectiveCounter:
    'a counter id "ct<n>", or the $name of a counter this batch creates, whose value the objective\'s first %d prints',
  objectiveCountdown: `{"seconds": s}, s 1..${INT32_MAX}: the time from the rule's switch-on whose time left the objective's first %t prints`,
  objectiveSeat: `a seat 0..${SEAT_MAX}, or "${THIS_SEAT}" in a rule with seats for the seat of each run: the one player whose mission objectives list the rule; omit it for every player`,
  skip: 'true or false: left out of the game',
  require: `how many conditions must hold: ${RULE_REQUIREMENTS.map((word) => `"${word}"`).join(', ')}`,
  repeat: 'false, true, {"every": seconds} or {"pause": seconds}',
  conditions: `a list of at most ${MAX_LIST_ENTRIES} lines {"kind": ..., fields}`,
  actions: `a list of at most ${MAX_LIST_ENTRIES} lines {"kind": ..., fields}`,
};

const ALL_KEYS = Object.keys(RuleValue.shape) as RuleKey[];
const HEADER_KEYS: readonly RuleKey[] = [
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
];
const TAKES: Readonly<Record<RuleMode, readonly RuleKey[]>> = {
  create: ALL_KEYS.filter((key) => key !== 'id'),
  replace: ALL_KEYS,
  patch: HEADER_KEYS,
};
const NEEDS: Readonly<Record<RuleMode, readonly RuleKey[]>> = {
  create: [],
  replace: ['active', 'visible', 'skip', 'require', 'repeat', 'conditions', 'actions'],
  patch: [],
};
/** The keys a patch clears with null. */
const CLEARED: ReadonlySet<string> = new Set<RuleKey>([
  'label',
  'seats',
  'objective',
  'objectiveCounter',
  'objectiveCountdown',
  'objectiveSeat',
]);

const PATCH_LINES =
  'A patch writes header fields; write lines with add_lines, set_fields or remove_line beside it, or replace the whole rule. ';
const HINTS: Readonly<Record<RuleMode, Readonly<Record<string, string>>>> = {
  create: { id: 'Ids are assigned by the server; name the new rule with "as": "$name". ' },
  replace: {},
  patch: {
    id: "The op's id names the rule. ",
    folder: 'A rule changes folder by a move op. ',
    conditions: PATCH_LINES,
    actions: PATCH_LINES,
  },
};

/** What a new rule is unless its create says otherwise: the editor's new rule, on at the start and
 *  firing once when all of its conditions hold. */
const NEW_RULE = {
  active: true,
  visible: false,
  skip: false,
  require: 'all',
  repeat: false,
  conditions: [],
  actions: [],
} as const satisfies Omit<AgentRule, 'id' | 'folder'>;

/** Whether `rule`, left with conditions and no actions, still fires: unless a never condition among
 *  conditions that must all hold keeps it from firing, as a divider's does. */
export const firesIdle = (rule: Pick<Rule, 'require' | 'conditions'>): boolean =>
  rule.conditions.length > 0 &&
  !(rule.require === 'all' && rule.conditions.some((line) => line.kind === NEVER));
const NEVER = 'never';

/** The note on a rule left with conditions and no actions, which no check flags: it still fires, so
 *  it switches off, and an objective of it is ticked done. */
export function noActionsNote(id: RuleId, rule: Pick<Rule, 'objective' | 'visible'>): string {
  if (rule.objective === undefined)
    return `${id} has no actions yet: when its conditions hold it fires and only switches itself off, which ruleActive and ruleLastHeld of other rules read.`;
  const ticked =
    rule.visible === true
      ? 'its objective is ticked done'
      : 'its objective is ticked done once setRuleVisible lists it';
  return `${id} is an objective with no actions: when its conditions hold it fires, ${ticked}, and nothing else happens.`;
}

/** Why `label` cannot be stored: longer than a label holds. An empty label is no label. */
export function labelProblem(label: string, path: JsonPath): Problem | null {
  if (label.length <= MAX_LABEL_CHARS) return null;
  return problem(
    path,
    'tooLong',
    `got ${label.length} characters. A label holds at most ${MAX_LABEL_CHARS}.`,
  );
}

/** A rule as an op writes it: the rule it stores, its folder, how it reads back where it differs, and
 *  the text records its lines' inline texts write. */
export interface RuleWrite {
  readonly rule: Rule;
  readonly folder: FolderId;
  readonly readBack: ReadBack | null;
  readonly texts: readonly TextWrite[];
}

export type RuleWriteCheck =
  | { readonly ok: true; readonly write: RuleWrite }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** What a rule op starts from: the rule as the agent reads it and as stored, or a new one's folder. */
export type RuleBase =
  | { readonly mode: 'create'; readonly folder: FolderId }
  | { readonly mode: 'replace' | 'patch'; readonly agent: AgentRule; readonly stored: Rule };

/** Where the lines a replace writes over stand in the stored rule: its id, and how many stored
 *  conditions come before the first one the agent reads (the folded interval). */
interface StoredLines {
  readonly rule: RuleId;
  readonly offset: number;
}

interface CheckedLines {
  readonly lines: (ConditionLine | ActionLine)[];
  readonly problems: Problem[];
  readonly texts: TextWrite[];
}

/** The lines of `list` as written, each checked against the line `previous` holds at its index. */
function linesOf(
  list: LineList,
  raw: readonly unknown[],
  previous: readonly (ConditionLine | ActionLine)[],
  path: JsonPath,
  batch: Batch,
  stored: StoredLines | null,
): CheckedLines {
  const checked: CheckedLines = { lines: [], problems: [], texts: [] };
  for (const [at, line] of raw.entries()) {
    const home =
      stored === null || previous[at] === undefined
        ? undefined
        : {
            kind: 'line' as const,
            rule: stored.rule,
            list,
            index: at + (list === 'conditions' ? stored.offset : 0),
          };
    const one = checkLine({ raw: line, path: [...path, at], list, previous: previous[at], home }, batch);
    if (one.line === null) checked.problems.push(...one.problems);
    else {
      checked.lines.push(one.line);
      checked.texts.push(...one.texts);
    }
  }
  return checked;
}

const keptLines = (lines: readonly (ConditionLine | ActionLine)[]): CheckedLines => ({
  lines: [...lines],
  problems: [],
  texts: [],
});

/**
 * The counter a rule's objective prints as `written` leaves it: a patch that leaves it out keeps the
 * rule's own, null clears it, and an id or a $name must name a counter once the batch is applied, but
 * for the one the rule already holds, which stays as the check list reports a counter that is gone.
 */
function objectiveCounterOf(
  written: string | null | undefined,
  mode: RuleMode,
  start: AgentRule | null,
  path: JsonPath,
  batch: Batch,
):
  | { readonly ok: true; readonly id: CounterRef | undefined }
  | { readonly ok: false; readonly problem: Problem } {
  if (written === undefined) return { ok: true, id: mode === 'patch' ? start?.objectiveCounter : undefined };
  if (written === null) return { ok: true, id: undefined };
  if (written === start?.objectiveCounter) return { ok: true, id: start.objectiveCounter };
  const named = batch.resolve(written, 'counter', path);
  if (!named.ok) return { ok: false, problem: named.problem };
  const gone = batch.missing(named.id, 'counter', path);
  // A counter the scope holds once the batch is applied has a counter id.
  return gone === null ? { ok: true, id: named.id as CounterRef } : { ok: false, problem: gone };
}

/**
 * The rule `value` writes as rule `id` from `base`, every key and line checked: unknown keys, keys the
 * mode needs, null where a key cannot be cleared, types, the label's length, the folder, objective and
 * objective counter named, each line ({@link checkLine}), and the time `repeat` places (`unfoldRule`).
 */
export function writtenRule(
  value: Readonly<Record<string, unknown>>,
  id: RuleId,
  base: RuleBase,
  path: JsonPath,
  batch: Batch,
): RuleWriteCheck {
  const { mode } = base;
  const problems = unknownKeys(value, TAKES[mode], path, (key) => HINTS[mode][key] ?? '');
  const refused = new Set<string>();
  for (const key of TAKES[mode]) {
    const at = [...path, key];
    if (value[key] === undefined && NEEDS[mode].includes(key)) {
      refused.add(key);
      problems.push(problem(at, 'missingField', `${key} is needed: ${KEY_TEXTS[key]}.`));
    } else if (value[key] === null && !(mode === 'patch' && CLEARED.has(key))) {
      refused.add(key);
      const clear = CLEARED.has(key) ? ' Omit it for none.' : '';
      problems.push(problem(at, 'nullValue', `got null. ${key} takes ${KEY_TEXTS[key]}.${clear}`));
    }
  }
  const taken = Object.fromEntries(TAKES[mode].map((key) => [key, value[key]]));
  const first = RuleValue.safeParse(taken);
  if (!first.success) {
    for (const issue of first.error.issues) {
      const key = TAKES[mode].find((each) => each === issue.path[0]);
      if (key === undefined || refused.has(key)) continue;
      refused.add(key);
      problems.push(
        problem([...path, key], 'invalidValue', `got ${sent(value[key])}. ${key} takes ${KEY_TEXTS[key]}.`),
      );
    }
  }
  // The keys left once the refused ones are out parse, so every other key and line is still checked.
  const parsed = RuleValue.safeParse(
    Object.fromEntries(Object.entries(taken).filter(([key]) => !refused.has(key))),
  );
  if (!parsed.success) return { ok: false, problems };
  const written = parsed.data;
  const start = base.mode === 'create' ? null : base.agent;

  if (written.id !== undefined) {
    const named = batch.resolve(written.id, 'rule', [...path, 'id']);
    if (!named.ok) problems.push(named.problem);
    else if (named.id !== id)
      problems.push(
        problem(
          [...path, 'id'],
          'invalidValue',
          `got "${written.id}". The value's id must be the op's id, ${id}.`,
        ),
      );
  }

  let folder: FolderId = base.mode === 'create' ? base.folder : base.agent.folder;
  if (written.folder !== undefined) {
    const at = [...path, 'folder'];
    const named = batch.resolve(written.folder, 'folder', at);
    if (!named.ok) problems.push(named.problem);
    else if (base.mode !== 'create' && named.id !== base.agent.folder) {
      const message = `got "${written.folder}"; ${id} stands in ${base.agent.folder}. Move it with a move op.`;
      problems.push(problem(at, 'useMove', message));
    } else {
      const gone = batch.missing(named.id, 'folder', at);
      if (gone !== null) problems.push(gone);
      // A folder id has the folder prefix, as the folder's things are listed under it.
      else folder = named.id as FolderId;
    }
  }

  const label = written.label === undefined ? (mode === 'patch' ? start?.label : undefined) : written.label;
  if (typeof label === 'string') {
    const long = labelProblem(label, [...path, 'label']);
    if (long !== null) problems.push(long);
  }

  const texts: TextWrite[] = [];
  const kept = mode === 'patch' ? start?.objective : undefined;
  let objective: string | null | undefined = written.objective === undefined ? kept : null;
  const at = [...path, 'objective'];
  if (isRecord(written.objective)) {
    const held =
      start?.objective === undefined
        ? undefined
        : { id: start.objective, home: { kind: 'objective', rule: id } as const };
    const inline = inlineText(written.objective, at, batch, held);
    if (inline.ok) {
      texts.push(inline.write);
      objective = inline.write.id;
    } else problems.push(...inline.problems);
  } else if (typeof written.objective === 'string' && written.objective === start?.objective) {
    // An objective the rule already holds stays, as the check list reports a text that is gone.
    objective = written.objective;
  } else if (typeof written.objective === 'string') {
    const named = batch.resolve(written.objective, 'text', at);
    const gone = named.ok ? batch.missing(named.id, 'text', at) : named.problem;
    if (gone !== null) problems.push(gone);
    else if (named.ok) objective = named.id;
  }

  const counter = objectiveCounterOf(
    written.objectiveCounter,
    mode,
    start,
    [...path, 'objectiveCounter'],
    batch,
  );
  if (!counter.ok) problems.push(counter.problem);
  const keptCountdown = mode === 'patch' ? start?.objectiveCountdown : undefined;
  const countdown =
    written.objectiveCountdown === undefined ? keptCountdown : (written.objectiveCountdown ?? undefined);
  const keptSeat = mode === 'patch' ? start?.objectiveSeat : undefined;
  const seat = written.objectiveSeat === undefined ? keptSeat : (written.objectiveSeat ?? undefined);
  const keptSeats = mode === 'patch' ? start?.seats : undefined;
  const listed = written.seats === undefined ? keptSeats : (written.seats ?? []);
  const seats = listed === undefined || listed.length === 0 ? undefined : [...listed].sort((a, b) => a - b);

  const lists = {
    conditions: start?.conditions ?? NEW_RULE.conditions,
    actions: start?.actions ?? NEW_RULE.actions,
  };
  const previous = base.mode === 'replace' ? base.agent : { conditions: [], actions: [] };
  const stored = base.mode === 'replace' ? { rule: id, offset: foldedFirst(base.agent) } : null;
  const conditions =
    written.conditions === undefined
      ? keptLines(lists.conditions)
      : linesOf(
          'conditions',
          written.conditions,
          previous.conditions,
          [...path, 'conditions'],
          batch,
          stored,
        );
  const actions =
    written.actions === undefined
      ? keptLines(lists.actions)
      : linesOf('actions', written.actions, previous.actions, [...path, 'actions'], batch, stored);
  problems.push(...conditions.problems, ...actions.problems);
  if (problems.length > 0) return { ok: false, problems };

  const agent: WrittenRule = {
    id,
    ...(typeof label === 'string' && label !== '' ? { label } : {}),
    ...(seats === undefined ? {} : { seats }),
    active: written.active ?? start?.active ?? NEW_RULE.active,
    visible: written.visible ?? start?.visible ?? NEW_RULE.visible,
    // A text id was resolved and found above.
    ...(typeof objective === 'string' ? { objective: objective as TextId } : {}),
    ...(counter.ok && counter.id !== undefined ? { objectiveCounter: counter.id } : {}),
    ...(countdown === undefined ? {} : { objectiveCountdown: countdown }),
    ...(seat === undefined ? {} : { objectiveSeat: seat }),
    skip: written.skip ?? start?.skip ?? NEW_RULE.skip,
    require: written.require ?? start?.require ?? NEW_RULE.require,
    repeat: written.repeat ?? start?.repeat ?? NEW_RULE.repeat,
    // A checked line of each list is a line of that list.
    conditions: conditions.lines as ConditionLine[],
    actions: actions.lines as ActionLine[],
  };
  const unfolded = unfoldRule(agent, base.mode === 'create' ? null : base.stored);
  if (!unfolded.ok) {
    const { code, message } = unfolded.refusal;
    return {
      ok: false,
      problems: [problem([...path, 'repeat'], code, `got ${sent(agent.repeat)}. ${message}`)],
    };
  }
  texts.push(...conditions.texts, ...actions.texts);
  return { ok: true, write: { rule: unfolded.rule, folder, readBack: unfolded.readBack, texts } };
}
