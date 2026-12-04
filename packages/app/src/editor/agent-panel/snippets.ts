/** The name a client lists the server under; the server reports the same (`SERVER_NAME` of
 *  `@open-northland/editor-agent/tools`, which the editor's first download does not load). */
export const AGENT_SERVER_NAME = 'northland-editor';
const LOOPBACK_ADDRESS = '127.0.0.1';
const MCP_PATH = '/mcp';
const JSON_INDENT = 2;

/** The clients the panel gives a ready configuration for. */
export type AgentClient = 'claudeCode' | 'codex' | 'cursor';

export interface ConnectionSnippet {
  readonly client: AgentClient;
  /** What the player pastes, never translated. */
  readonly code: string;
}

/** The address the shell's server answers at. */
export const agentAddress = (port: number): string => `http://${LOOPBACK_ADDRESS}:${port}${MCP_PATH}`;

/** Each client's configuration for the server at `address`, in the shape its documentation gives. */
export function connectionSnippets(address: string): readonly ConnectionSnippet[] {
  const cursor = { mcpServers: { [AGENT_SERVER_NAME]: { url: address } } };
  return [
    { client: 'claudeCode', code: `claude mcp add --transport http ${AGENT_SERVER_NAME} ${address}` },
    { client: 'codex', code: `[mcp_servers.${AGENT_SERVER_NAME}]\nurl = "${address}"` },
    { client: 'cursor', code: JSON.stringify(cursor, null, JSON_INDENT) },
  ];
}
