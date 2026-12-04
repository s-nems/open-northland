import { refusalLine, refused, type ToolReply } from '../call/index.js';
import { APPLY_EDITS } from '../edits/index.js';
import { READ_PLAYERS } from '../players/index.js';
import type { AgentPorts } from '../ports/index.js';
import { trimmedSchema } from '../reads/args.js';
import { READ_TOOLS } from '../reads/index.js';
import type { AgentSession } from '../session/index.js';
import { FIND_SPOTS } from '../spots/index.js';
import { READ_TERRAIN } from '../terrain/index.js';
import { nearestWords } from '../words/index.js';
import type { AgentTool, ListedTool } from './tool.js';

/** A tool as a client lists it, its schema trimmed of what tells an agent nothing. */
const listed = (tool: AgentTool): AgentTool => ({ ...tool, inputSchema: trimmedSchema(tool.inputSchema) });

/** Every tool, in the order a server lists them: the reads, the players, the terrain and its spots,
 *  then the write. */
export const AGENT_TOOLS: readonly AgentTool[] = [
  ...READ_TOOLS,
  READ_PLAYERS,
  READ_TERRAIN,
  FIND_SPOTS,
  APPLY_EDITS,
].map(listed);

/** The MCP `tools/list` payload of every tool, pure so a build can evaluate it once. */
export function toolListing(): readonly ListedTool[] {
  return AGENT_TOOLS.map(({ name, description, inputSchema, readOnly }) => ({
    name,
    description,
    inputSchema,
    annotations: { readOnlyHint: readOnly },
  }));
}

/** How many tool names an unknown name is answered with. An agent design value. */
const NEAREST_TOOLS = 3;
/** The most characters of an unexpected error's message a refusal quotes. An agent design value. */
const MAX_ERROR_CHARS = 200;

export type CallRefusalCode = 'unknownTool' | 'internal';

const byName: ReadonlyMap<string, AgentTool> = new Map(AGENT_TOOLS.map((tool) => [tool.name, tool]));

/** The first line of `error`'s message, clipped: what went wrong without a stack or a path. */
function errorLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const [first = ''] = message.split('\n');
  return first.length > MAX_ERROR_CHARS ? `${first.slice(0, MAX_ERROR_CHARS)}...` : first;
}

/**
 * Calls tool `name` with `args` as a server would: an unknown name is refused with the nearest names,
 * and a handler that throws answers a refusal instead of failing the call.
 */
export async function callTool(
  ports: AgentPorts,
  session: AgentSession,
  name: string,
  args: unknown,
): Promise<ToolReply> {
  const tool = byName.get(name);
  if (tool === undefined) {
    const nearest = nearestWords(name, byName.keys(), NEAREST_TOOLS).join(', ');
    const message = `no tool "${name}". Nearest: ${nearest}. Tools: ${[...byName.keys()].join(', ')}.`;
    return refused(refusalLine('unknownTool' satisfies CallRefusalCode, message));
  }
  try {
    return await tool.handle(ports, session, args);
  } catch (error) {
    const message = `${name} failed unexpectedly (${errorLine(error)}). Retrying will not help.`;
    return refused(refusalLine('internal' satisfies CallRefusalCode, message));
  }
}
