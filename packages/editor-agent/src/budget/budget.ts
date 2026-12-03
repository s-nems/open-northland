import type { ToolReply } from '../call/index.js';

/** Characters a token of English text and ids takes on average. An agent design value, rounded down
 *  so the budget errs short. */
export const CHARS_PER_TOKEN = 4;
/** The tokens a response is cut at by default. An agent design value. */
export const DEFAULT_RESPONSE_TOKENS = 6000;
export const DEFAULT_RESPONSE_CHARS = DEFAULT_RESPONSE_TOKENS * CHARS_PER_TOKEN;
/** The most characters any response holds, whatever a single row needs. An agent design value. */
export const HARD_CAP_CHARS = 45_000;

const CUT_NOTE = `\n[cut at the ${HARD_CAP_CHARS.toLocaleString('en')}-character cap; narrow the call]`;

/** `reply` cut to {@link HARD_CAP_CHARS}, saying so where it was cut. */
export function cappedReply(reply: ToolReply): ToolReply {
  if (reply.text.length <= HARD_CAP_CHARS) return reply;
  return { ...reply, text: `${reply.text.slice(0, HARD_CAP_CHARS - CUT_NOTE.length)}${CUT_NOTE}` };
}
