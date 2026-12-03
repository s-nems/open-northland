import type { SubMapId } from '@open-northland/data';
import type { AgentPorts, MapPort } from '../ports/index.js';
import { type AgentSession, type CallStart, headerLine, resolveScope } from '../session/index.js';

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
  readonly start: CallStart;
}

export type CallAnswer =
  | { readonly ok: true; readonly call: Call }
  | { readonly ok: false; readonly reply: ToolReply };

export type RefusalCode = 'noMap' | 'scopeRequired' | 'unknownScope';

/** A refusal row as every tool prints it: a stable code, then what would work. */
export const refusalLine = (code: string, message: string): string => `${code}  ${message}`;

export const refused = (text: string): ToolReply => ({ text, isError: true });

const NO_MAP = 'No map is open in the editor. Ask the player to open a map, then call again.';

/** Starts a call: the open map, the scope the call names and the player's edits since the last one. */
export function openCall(ports: AgentPorts, session: AgentSession, scope: string | undefined): CallAnswer {
  const map = ports.map();
  if (map === null) return { ok: false, reply: refused(refusalLine('noMap' satisfies RefusalCode, NO_MAP)) };
  const answer = resolveScope(map.model, scope);
  if (!answer.ok) {
    const { code, message } = answer.refusal;
    return { ok: false, reply: refused(refusalLine(code, message)) };
  }
  const start = session.begin(map.model, answer.scope);
  return { ok: true, call: { ports, session, map, scope: answer.scope, start } };
}

/** A response: the header, then `body`. The header is read last, after any commit of the call. */
export function replied(call: Call, body: string, isError = false): ToolReply {
  return { text: `${headerLine(call.map.model, call.scope, call.start)}\n${body}`, isError };
}
