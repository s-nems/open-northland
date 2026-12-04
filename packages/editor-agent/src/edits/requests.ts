import { jsonFingerprint } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import { type AgentSession, type MapMemory, type StepStates, stepStands } from '../session/index.js';
import { isRecord } from './envelope.js';

/** The most request ids a session remembers; the oldest is forgotten first. An agent design value:
 *  a retry comes within a few calls of the first try. */
export const MAX_REMEMBERED_REQUESTS = 64;

interface Remembered {
  readonly payload: string;
  readonly body: string;
  /** Null for a call that changed nothing and recorded no step. */
  readonly step: StepStates | null;
}

/** The last dry run's arguments and the rev it was answered at; a write of the same arguments at that
 *  rev answers in short. */
interface DryRun {
  readonly payload: string;
  readonly rev: number;
}

const DRY_RUN: MapMemory<{ last: DryRun | null }> = { make: () => ({ last: null }) };

/** Keeps that a dry run of `payload` was answered at `rev`. */
export function rememberDryRun(session: AgentSession, payload: string, rev: number): void {
  session.kept(DRY_RUN).last = { payload, rev };
}

/** Whether the last dry run had `payload` and the map stands at its rev; forgotten either way. */
export function followsDryRun(session: AgentSession, payload: string, rev: number): boolean {
  const memory = session.kept(DRY_RUN);
  const { last } = memory;
  memory.last = null;
  return last !== null && last.payload === payload && last.rev === rev;
}

/** What a request id says about a call: new, a retry of a call whose step still stands, of one the
 *  player undid, of one the history no longer tells about, or reused for another call. */
export type Recall =
  | { readonly kind: 'new' }
  | { readonly kind: 'replay'; readonly body: string }
  | { readonly kind: 'undone' }
  | { readonly kind: 'untold'; readonly body: string }
  | { readonly kind: 'reused' };

/** The answers of the open map's applied calls by request id. */
const REQUESTS: MapMemory<Map<string, Remembered>> = { make: () => new Map() };

/** The fingerprint of a call's arguments that a retry must repeat; `dry_run` is no part of it. */
export function payloadOf(args: unknown): string {
  if (!isRecord(args)) return jsonFingerprint(args);
  const { dry_run: _, ...rest } = args;
  return jsonFingerprint(rest);
}

/** What `requestId` with `payload` is on the open map. */
export function recall(session: AgentSession, history: History, requestId: string, payload: string): Recall {
  const held = session.kept(REQUESTS).get(requestId);
  if (held === undefined) return { kind: 'new' };
  if (held.payload !== payload) return { kind: 'reused' };
  if (held.step === null) return { kind: 'replay', body: held.body };
  const stands = stepStands(history, held.step);
  if (stands === null) return { kind: 'untold', body: held.body };
  return stands ? { kind: 'replay', body: held.body } : { kind: 'undone' };
}

/** Keeps the answer of an applied call under `requestId`, with the step it recorded. */
export function remember(
  session: AgentSession,
  requestId: string,
  payload: string,
  body: string,
  step: StepStates | null,
): void {
  const memory = session.kept(REQUESTS);
  memory.delete(requestId);
  memory.set(requestId, { payload, body, step });
  for (const oldest of memory.keys()) {
    if (memory.size <= MAX_REMEMBERED_REQUESTS) break;
    memory.delete(oldest);
  }
}
