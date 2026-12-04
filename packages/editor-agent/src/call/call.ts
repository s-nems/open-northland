import type { SubMapId } from '@open-northland/data';
import type { AgentPorts, MapPort } from '../ports/index.js';
import {
  type AgentSession,
  briefHeader,
  type CallStart,
  headerLine,
  MAIN_SCOPE,
  resolveScope,
} from '../session/index.js';

/** What a tool answers: the text the agent reads, and whether it is a refusal. */
export interface ToolReply {
  readonly text: string;
  readonly isError: boolean;
}

/** One tool call on a scope of the open map. */
export interface Call {
  readonly ports: AgentPorts;
  readonly session: AgentSession;
  readonly map: MapPort;
  readonly scope: SubMapId | null;
  /** A read on a map with sub-maps that named no scope, which reads the main map and says so. */
  readonly defaulted: boolean;
  readonly start: CallStart;
}

export type CallAnswer =
  | { readonly ok: true; readonly call: Call }
  | { readonly ok: false; readonly reply: ToolReply };

export type RefusalCode = 'noMap' | 'scopeRequired' | 'unknownScope';

/** A refusal row as every tool prints it: a stable code, then what would work. */
export const refusalLine = (code: string, message: string): string => `${code}  ${message}`;

export const refused = (text: string): ToolReply => ({ text, isError: true });

/** A refusal given before the call's scope is known, such as for its arguments: under the brief
 *  header `map "Title" | rev N` while a map is open. */
export function refusedOnMap(ports: AgentPorts, session: AgentSession, text: string): ToolReply {
  const map = ports.map();
  return refused(map === null ? text : `${briefHeader(map.model, session.rev(map))}\n${text}`);
}

const NO_MAP = 'No map is open in the editor. Ask the player to open a map, then call again.';

/** Whether a call reads, and takes the main map where it names no scope, or writes, and must name one
 *  on a map with sub-maps. */
export type CallUse = 'read' | 'write';

/** Starts a call: the open map, the scope the call names and the player's edits since the last one. */
export function openCall(
  ports: AgentPorts,
  session: AgentSession,
  scope: string | undefined,
  use: CallUse,
): CallAnswer {
  const map = ports.map();
  if (map === null) return { ok: false, reply: refused(refusalLine('noMap' satisfies RefusalCode, NO_MAP)) };
  const defaulted = use === 'read' && scope === undefined && map.model.subMaps.size > 0;
  const answer = resolveScope(map.model, defaulted ? MAIN_SCOPE : scope);
  if (!answer.ok) {
    const { code, message } = answer.refusal;
    return { ok: false, reply: refusedOnMap(ports, session, refusalLine(code, message)) };
  }
  const start = session.begin(map, answer.scope);
  return { ok: true, call: { ports, session, map, scope: answer.scope, defaulted, start } };
}

/** A response: the header, then `body`. The header is read last, so its rev counts a commit of the
 *  call. */
export function replied(call: Call, body: string, isError = false): ToolReply {
  const { model } = call.map;
  const start = { ...call.start, rev: call.session.rev(call.map) };
  return { text: `${headerLine(model, call.scope, start, call.defaulted)}\n${body}`, isError };
}
