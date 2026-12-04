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

/** The MCP tool annotations, each a hint for the client; a listing read back promises only
 *  `readOnlyHint`. */
export interface ToolAnnotations {
  readonly title?: string;
  readonly readOnlyHint: boolean;
  /** Meaningful for a write only: whether it may change or delete what stands, not only add. */
  readonly destructiveHint?: boolean;
  readonly idempotentHint?: boolean;
  /** False: every tool works on the map open in the editor and nothing outside it. */
  readonly openWorldHint?: false;
}

/** A tool as MCP `tools/list` answers it. */
export interface ListedTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations: ToolAnnotations;
}
