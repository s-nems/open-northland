import { refusalLine } from '../call/index.js';
import { CODE_CONCEPTS, type EditCode, UNFIXABLE } from './codes.js';

/** A place in the agent's own JSON: keys and list indexes from the call's arguments. */
export type JsonPath = readonly (string | number)[];

/** One reason the batch is refused: where in the call, its code, and what was sent and what would work. */
export interface Problem {
  /** Null for the call as a whole. */
  readonly path: JsonPath | null;
  readonly code: EditCode;
  readonly message: string;
}

/** The most problem rows a refusal prints. An agent design value: the rest wait for the next try. */
export const MAX_PROBLEM_ROWS = 40;
/** The most characters of a sent value a row quotes. An agent design value. */
export const SENT_CHARS = 80;
const CLIPPED = '…';
const UNFIXABLE_TEXT = 'Retrying will not help.';

export const problem = (path: JsonPath | null, code: EditCode, message: string): Problem => ({
  path,
  code,
  message,
});

/** `ops[3].value.actions[0].job`. */
export function pathText(path: JsonPath): string {
  return path.map((key, at) => (typeof key === 'number' ? `[${key}]` : at === 0 ? key : `.${key}`)).join('');
}

/** A sent value as a row quotes it: its JSON, clipped. */
export function sent(value: unknown): string {
  const text = value === undefined ? 'nothing' : (JSON.stringify(value) ?? String(value));
  return text.length <= SENT_CHARS ? text : `${text.slice(0, SENT_CHARS)}${CLIPPED}`;
}

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

function row({ path, code, message }: Problem): string {
  const text = UNFIXABLE.has(code) ? `${message} ${UNFIXABLE_TEXT}` : message;
  const line = refusalLine(code, text);
  return path === null ? line : `${pathText(path)}  ${line}`;
}

/** The rows of a group printed in full before the rest is counted. An agent design value. */
const SHOWN_OF_GROUP = 2;
/** The fewest problems of one shape folded into a count: below it every row prints. An agent design
 *  value: a fold must hide at least two rows. */
const FOLDED_GROUP = SHOWN_OF_GROUP + 2;
/** The most paths a folded group lists one by one. An agent design value. */
const MAX_GROUP_PATHS = 20;

const QUOTED = /"(?:[^"\\]|\\.)*"/g;
const INNERMOST = /\{[^{}]*\}|\[[^[\]]*\]/g;
const NUMBERED = /\b[a-z]*\d+\b/gi;

/** A message with what varies between alike problems taken out: quoted values, JSON, ids and numbers. */
function messageShape(message: string): string {
  let shape = message.replace(QUOTED, '""');
  for (let last = ''; last !== shape; ) {
    last = shape;
    shape = shape.replace(INNERMOST, '{}');
  }
  return shape.replace(NUMBERED, '#');
}

const shapeKey = ({ path, code, message }: Problem): string =>
  `${code}\n${path === null ? '' : pathText(path).replace(NUMBERED, '#')}\n${messageShape(message)}`;

/** `3..5, 9`: whole numbers in order, runs joined. */
function rangesText(numbers: readonly number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let at = 0; at < sorted.length; ) {
    let end = at;
    while (sorted[end + 1] === (sorted[end] ?? 0) + 1) end += 1;
    runs.push(end === at ? String(sorted[at]) : `${sorted[at]}..${sorted[end]}`);
    at = end + 1;
  }
  return runs.join(', ');
}

/** `ops[3..97].expect`: the paths of alike problems, as ranges where they differ only in their first
 *  index, else one by one. */
function pathsText(paths: readonly (JsonPath | null)[]): string {
  const given = paths.filter((path): path is JsonPath => path !== null);
  const [first] = given;
  const index = first?.findIndex((key) => typeof key === 'number') ?? -1;
  const rest = (path: JsonPath): string => pathText(path.filter((_, at) => at !== index));
  const ranged =
    first !== undefined &&
    index >= 0 &&
    given.every((path) => typeof path[index] === 'number' && rest(path) === rest(first));
  if (ranged) {
    const numbers = given.map((path) => Number(path[index]));
    const head = pathText(first.slice(0, index));
    const tail = pathText(['', ...first.slice(index + 1)]);
    return `${head}[${rangesText(numbers)}]${tail}`;
  }
  const named = given.slice(0, MAX_GROUP_PATHS).map(pathText);
  const more = given.length - named.length;
  return more > 0 ? `${named.join(', ')} and ${more} more` : named.join(', ');
}

/** The rows of `problems`, alike problems (one code, one shape of path and message) folded after the
 *  first two into a count with their paths. */
function groupedRows(problems: readonly Problem[]): string[] {
  const groups = new Map<string, Problem[]>();
  for (const each of problems) {
    const key = shapeKey(each);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [each]);
    else group.push(each);
  }
  return [...groups.values()].flatMap((group) => {
    if (group.length < FOLDED_GROUP) return group.map(row);
    const folded = group.slice(SHOWN_OF_GROUP);
    const more = `... and ${folded.length} more with the same problem at ${pathsText(folded.map((each) => each.path))}`;
    return [...group.slice(0, SHOWN_OF_GROUP).map(row), more];
  });
}

/** The path of a key of an op itself, beside `op` and `type`: `ops[2].folder`. */
const OP_KEY_DEPTH = 3;
const OP_FORM_CODES: ReadonlySet<EditCode> = new Set(['unknownKey', 'missingField']);

/** The concept explaining `each`'s mistake: by its code, or the op form for a key of the op itself. */
function conceptOf({ code, path }: Problem): string | undefined {
  if (OP_FORM_CODES.has(code) && path?.length === OP_KEY_DEPTH) return 'ops';
  return CODE_CONCEPTS[code];
}

/** `Read search_catalogue concepts "lineOps" (lineMismatch), "ifMatch" (stale).`: once per refusal. */
function conceptLine(problems: readonly Problem[]): string[] {
  const codes = new Map<string, Set<EditCode>>();
  for (const each of problems) {
    const concept = conceptOf(each);
    if (concept !== undefined) codes.set(concept, (codes.get(concept) ?? new Set()).add(each.code));
  }
  if (codes.size === 0) return [];
  const named = [...codes].map(([concept, found]) => `${JSON.stringify(concept)} (${[...found].join(', ')})`);
  return [`Read search_catalogue ${codes.size === 1 ? 'concept' : 'concepts'} ${named.join(', ')}.`];
}

/** The body of a refusal: `Nothing was applied. 2 problems in 4 ops.`, then a row per problem, alike
 *  ones folded. */
export function refusalText(problems: readonly Problem[], ops: number): string {
  const head = `Nothing was applied. ${counted(problems.length, 'problem', 'problems')} in ${counted(ops, 'op', 'ops')}.`;
  const rows = groupedRows(problems);
  const shown = rows.slice(0, MAX_PROBLEM_ROWS);
  const rest = rows.length - shown.length;
  const more = rest > 0 ? [`${counted(rest, 'more row', 'more rows')} not shown; fix these first.`] : [];
  return [head, ...shown, ...more, ...conceptLine(problems)].join('\n');
}
