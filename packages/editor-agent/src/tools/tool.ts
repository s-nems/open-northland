import type { ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import type { AgentSession } from '../session/index.js';

export type ToolHandler = (
  ports: AgentPorts,
  session: AgentSession,
  args: unknown,
) => ToolReply | Promise<ToolReply>;

/** A tool as a server lists it: what an agent reads to choose and call it, and its handler. */
export interface AgentTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  /** True for a tool that never commits an edit; a host tells the write tools apart by it. */
  readonly readOnly: boolean;
  readonly handle: ToolHandler;
}

/** A tool as MCP `tools/list` answers it. */
export interface ListedTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations: { readonly readOnlyHint: boolean };
}
