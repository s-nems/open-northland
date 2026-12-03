import { refusalLine } from '../call/index.js';
import { type EditCode, UNFIXABLE } from './codes.js';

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

/** The body of a refusal: `Nothing was applied. 2 problems in 4 ops.`, then a row per problem. */
export function refusalText(problems: readonly Problem[], ops: number): string {
  const head = `Nothing was applied. ${counted(problems.length, 'problem', 'problems')} in ${counted(ops, 'op', 'ops')}.`;
  const shown = problems.slice(0, MAX_PROBLEM_ROWS).map(row);
  const rest = problems.length - shown.length;
  const more =
    rest > 0 ? [`${counted(rest, 'more problem', 'more problems')} not shown; fix these first.`] : [];
  return [head, ...shown, ...more].join('\n');
}
