import { jsonFingerprint } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import {
  type AgentSession,
  type MapMemory,
  type SeenDocuments,
  type StepStates,
  stepStands,
} from '../session/index.js';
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

/** The most checked batches a session keeps for `apply`; the oldest is forgotten first. An agent design
 *  value: an agent applies the batch it has just checked. */
export const MAX_CHECKED_BATCHES = 8;
/** The hex digits of a batch's fingerprint its token keeps. An agent design value. */
const TOKEN_CHARS = 8;

/** A batch a dry run checked: its call's arguments but dry_run, the rev and the scope's documents it
 *  was checked at. */
export interface CheckedBatch {
  readonly args: Readonly<Record<string, unknown>>;
  readonly rev: number;
  readonly documents: SeenDocuments;
}

/** What became of a spent token: its batch applied, or refused because the map changed after the check. */
export type SpentCheck = 'applied' | 'stale';

/** The most spent tokens a session remembers, apart from the checked batches, so a spent token says
 *  why it applies nothing. An agent design value. */
const MAX_SPENT_TOKENS = 64;

/** The checked batches by token, oldest first. */
const CHECKED: MapMemory<Map<string, CheckedBatch>> = { make: () => new Map() };
/** The spent tokens, oldest first, with what became of each. */
const SPENT: MapMemory<Map<string, Spent>> = { make: () => new Map() };

/** The call an applied token's batch ran as, which a retry of that call under its request id recalls:
 *  its arguments' fingerprint and the scope it named. */
export interface AppliedCall {
  readonly payload: string;
  readonly scope?: string;
}

interface Spent {
  readonly spent: SpentCheck;
  readonly applied?: AppliedCall;
}

/** Keeps `value` under `key` as the newest of `memory`, the oldest dropped past `most`. */
function keepNewest<Value>(memory: Map<string, Value>, key: string, value: Value, most: number): void {
  memory.delete(key);
  memory.set(key, value);
  for (const oldest of memory.keys()) {
    if (memory.size <= most) break;
    memory.delete(oldest);
  }
}

/** `args` without dry_run: the call that commits what a dry run of `args` checked. */
export function withoutDryRun(args: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const { dry_run: _, ...rest } = args;
  return rest;
}

/** Keeps `batch` for `apply` and gives its token, the same for the same arguments at the same rev. */
export function rememberChecked(session: AgentSession, batch: CheckedBatch): string {
  const token = jsonFingerprint({ args: batch.args, rev: batch.rev }).slice(0, TOKEN_CHARS);
  session.kept(SPENT).delete(token);
  keepNewest(session.kept(CHECKED), token, batch, MAX_CHECKED_BATCHES);
  return token;
}

/** The batch `token` names, what became of it once spent, or `unknown` for a token the session lacks. */
export function checkedBatch(session: AgentSession, token: string): CheckedBatch | SpentCheck | 'unknown' {
  return session.kept(CHECKED).get(token) ?? session.kept(SPENT).get(token)?.spent ?? 'unknown';
}

/** The call token `token` applied its batch as; undefined for a token that did not apply. */
export const appliedCall = (session: AgentSession, token: string): AppliedCall | undefined =>
  session.kept(SPENT).get(token)?.applied;

/** Spends `token`, which applies once. */
export function spendChecked(
  session: AgentSession,
  token: string,
  spent: SpentCheck,
  applied?: AppliedCall,
): void {
  session.kept(CHECKED).delete(token);
  keepNewest(
    session.kept(SPENT),
    token,
    applied === undefined ? { spent } : { spent, applied },
    MAX_SPENT_TOKENS,
  );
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
  keepNewest(session.kept(REQUESTS), requestId, { payload, body, step }, MAX_REMEMBERED_REQUESTS);
}
