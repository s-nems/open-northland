import { jsonFingerprint } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import type { AgentSession } from '../session/index.js';

/** The most request ids a session remembers; the oldest is forgotten first. An agent design value:
 *  a retry comes within a few calls of the first try. */
export const MAX_REMEMBERED_REQUESTS = 64;

interface Remembered {
  readonly payload: string;
  readonly model: MapModel;
  readonly body: string;
}

/** What a request id says about a call: new, a retry of an applied call, or reused for another one. */
export type Recall =
  | { readonly kind: 'new' }
  | { readonly kind: 'replay'; readonly body: string }
  | { readonly kind: 'reused' };

const memories = new WeakMap<AgentSession, Map<string, Remembered>>();

function memoryOf(session: AgentSession): Map<string, Remembered> {
  const known = memories.get(session);
  if (known !== undefined) return known;
  const memory = new Map<string, Remembered>();
  memories.set(session, memory);
  return memory;
}

/** The fingerprint of a call's arguments that a retry must repeat. */
export const payloadOf = (args: unknown): string => jsonFingerprint(args);

/** What `requestId` with `payload` is on `model`: a request id of another open map is new. */
export function recall(session: AgentSession, model: MapModel, requestId: string, payload: string): Recall {
  const held = memoryOf(session).get(requestId);
  if (held === undefined || held.model !== model) return { kind: 'new' };
  return held.payload === payload ? { kind: 'replay', body: held.body } : { kind: 'reused' };
}

/** Keeps the answer of an applied call under `requestId`. */
export function remember(
  session: AgentSession,
  model: MapModel,
  requestId: string,
  payload: string,
  body: string,
): void {
  const memory = memoryOf(session);
  memory.delete(requestId);
  memory.set(requestId, { payload, model, body });
  for (const oldest of memory.keys()) {
    if (memory.size <= MAX_REMEMBERED_REQUESTS) break;
    memory.delete(oldest);
  }
}
