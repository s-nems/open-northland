import { cappedReply, DEFAULT_RESPONSE_CHARS } from '../budget/index.js';
import { type Call, replied, type ToolReply } from '../call/index.js';
import { headerLine } from '../session/index.js';

/** The header lines of a reply, which a cut keeps. */
const HEADER_LINES = 1;

/** The answer of a read: header and `body`, within the hard cap. */
export const answered = (call: Call, body: string, isError = false): ToolReply =>
  cappedReply(replied(call, body, isError), { head: HEADER_LINES });

/** The characters a list may take after the header and `before`, the lines above it. */
export function listRoom(call: Call, before: readonly string[]): number {
  const header = headerLine(call.map.model, call.scope, call.start, call.defaulted).length + 1;
  return DEFAULT_RESPONSE_CHARS - header - before.reduce((sum, line) => sum + line.length + 1, 0);
}
