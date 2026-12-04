import { join } from 'node:path';
import { type AgentBridge, type AgentCall, createAgentBridge } from './bridge.js';
import { listenMcp, type McpHttpServer } from './http.js';
import { EDITOR_AGENT_LISTING_FILE, readAgentListing } from './listing.js';
import { answerMcp, type McpServer } from './rpc.js';
import type { EditorAgentStatus } from './switch.js';

/** The running editor agent server and the bridge its tool calls cross to the page by. */
export interface EditorAgent {
  readonly bridge: AgentBridge;
  readonly status: EditorAgentStatus;
  close(): Promise<void>;
}

export interface EditorAgentSetup {
  /** The ports to try in order (`editorAgentPorts`). */
  readonly ports: readonly number[];
  /** The folder of `main.cjs`, which holds the build-time listing. */
  readonly bundleDir: string;
  /** The app's version, which the server reports itself under. */
  readonly version: string;
  /** Sends a call to the game page; false while none can take it. */
  readonly send: (call: AgentCall) => boolean;
}

/** Starts the local MCP server. One that cannot start (no free port, no listing) stays on without a
 *  port and says why once. */
export async function startEditorAgent({
  ports,
  bundleDir,
  version,
  send,
}: EditorAgentSetup): Promise<EditorAgent> {
  const bridge = createAgentBridge(send);
  let server: McpHttpServer | null = null;
  try {
    const mcp: McpServer = {
      ...readAgentListing(join(bundleDir, EDITOR_AGENT_LISTING_FILE)),
      version,
      call: (name, args, signal) => bridge.call(name, args, signal),
    };
    server = await listenMcp((request) => answerMcp(mcp, request), ports);
  } catch (error) {
    console.error('The editor agent server did not start:', error instanceof Error ? error.message : error);
  }
  const running = server;
  return {
    bridge,
    status: { enabled: true, port: running?.port ?? null },
    close: async () => running?.close(),
  };
}
