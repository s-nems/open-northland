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
  readonly handle: ToolHandler;
}
