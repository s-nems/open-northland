import {
  type CursorAnswer,
  cappedReply,
  DEFAULT_RESPONSE_CHARS,
  type ListRow,
  listPage,
  rowsOf,
} from '../budget/index.js';
import { type Call, replied, type ToolReply } from '../call/index.js';
import { type AgentSession, headerLine, type MapMemory } from '../session/index.js';

/** The header lines of a reply, which a cut keeps. */
const HEADER_LINES = 1;

/** The answer of a read: header and `body`, within the hard cap. */
export const answered = (call: Call, body: string, isError = false): ToolReply =>
  cappedReply(replied(call, body, isError), { head: HEADER_LINES });

/** The lines of how to read an answer the session already gave, by a key of their own. */
const SAID: MapMemory<Set<string>> = { make: () => new Set() };

/** Whether this is the first time the session says what `key` names; from now on it has said it. */
export function firstTime(session: AgentSession, key: string): boolean {
  const said = session.kept(SAID);
  if (said.has(key)) return false;
  said.add(key);
  return true;
}

/** The characters a list may take after the header and `before`, the lines above it. */
function listRoom(call: Call, before: readonly string[]): number {
  const header = headerLine(call.map.model, call.scope, call.start).length + 1;
  return DEFAULT_RESPONSE_CHARS - header - before.reduce((sum, line) => sum + line.length + 1, 0);
}

/** Where a list answers from: the cursor its call read, the key of that call and what narrows it. */
export interface ListPaging {
  readonly page: Extract<CursorAnswer, { readonly ok: true }>;
  readonly key: string;
  readonly narrow: string;
}

/** The answer of a list: `before`, then the rows of the page asked that fit the room it leaves. */
export function answeredList(
  call: Call,
  before: readonly string[],
  rows: readonly ListRow[],
  { page, key, narrow }: ListPaging,
): ToolReply {
  const { text } = listPage(rowsOf(rows), {
    offset: page.offset,
    rev: call.start.rev,
    key,
    changedSince: page.changedSince,
    room: listRoom(call, before),
    narrow,
  });
  return answered(call, [...before, text].join('\n'));
}
