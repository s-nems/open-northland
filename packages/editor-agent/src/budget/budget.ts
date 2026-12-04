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

/** The lines of a reply a cut keeps whole: its first `head` lines and its last `tail` lines. */
export interface CutKeep {
  readonly head?: number;
  readonly tail?: number;
}

/**
 * `reply` cut to {@link HARD_CAP_CHARS}, saying so where it was cut. The cut falls between the lines
 * `keep` names, at a line's end where one fits, and the last lines follow the note; where those lines
 * alone pass the cap the whole text is cut from its end.
 */
export function cappedReply(reply: ToolReply, keep: CutKeep = {}): ToolReply {
  const { text } = reply;
  if (text.length <= HARD_CAP_CHARS) return reply;
  const lines = text.split('\n');
  const head = Math.min(keep.head ?? 0, lines.length);
  const tail = Math.min(keep.tail ?? 0, lines.length - head);
  const first = lines.slice(0, head).join('\n');
  const last = tail === 0 ? '' : `\n${lines.slice(lines.length - tail).join('\n')}`;
  const middle = lines.slice(head, lines.length - tail).join('\n');
  const joint = head > 0 ? 1 : 0;
  const room = HARD_CAP_CHARS - CUT_NOTE.length - first.length - last.length - joint;
  if (room < 0) return { ...reply, text: `${text.slice(0, HARD_CAP_CHARS - CUT_NOTE.length)}${CUT_NOTE}` };
  const kept = middle.slice(0, room);
  const lineEnd = kept.lastIndexOf('\n');
  const cut = lineEnd > 0 ? kept.slice(0, lineEnd) : kept;
  return { ...reply, text: `${first}${head > 0 ? '\n' : ''}${cut}${CUT_NOTE}${last}` };
}
