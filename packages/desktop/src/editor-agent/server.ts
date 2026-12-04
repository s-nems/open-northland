import { join } from 'node:path';
import { type AgentBridge, type AgentCall, createAgentBridge } from './bridge.js';
import { claudeDesktopBundle } from './claude-desktop/bundle.js';
import { listenMcp } from './http.js';
import { createEditorAgentLifetime, type EditorAgentLifetime } from './lifetime.js';
import { type AgentListing, EDITOR_AGENT_LISTING_FILE, readAgentListing } from './listing.js';
import { answerMcp, type McpServer, type ToolAnswer } from './rpc.js';
import { readEditorAgentSettings, writeEditorAgentSettings } from './settings.js';
import { agentOverrides } from './switch.js';

/** The bridge the agent's tool calls cross to the page by, and the switch of the server that takes them. */
export interface EditorAgent {
  readonly bridge: AgentBridge;
  readonly lifetime: EditorAgentLifetime;
  /** The Claude Desktop extension that runs the stdio proxy, as `.mcpb` bytes. */
  claudeBundle(): Promise<Uint8Array>;
}

export interface EditorAgentSetup {
  /** The profile's `editor-agent.json`. */
  readonly settingsPath: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The folder of `main.cjs`, which holds the build-time listing and the stdio proxy. */
  readonly bundleDir: string;
  /** The square icon the Claude Desktop extension shows. */
  readonly iconPath: string;
  /** The app's version, which the server reports itself under. */
  readonly version: string;
  /** Sends a call to the game page; false while none can take it. */
  readonly send: (call: AgentCall) => boolean;
}

/** What a call answers once the server stopped while it waited or ran: the player switched it off, left
 *  the map editor or quit the game. */
export const SWITCHED_OFF: ToolAnswer = {
  text: 'The player switched the AI connection off, left the map editor or quit the game. A call that was running may or may not have been applied. Ask the player to open a map in the map editor and switch the connection on before you call again.',
  isError: true,
};

/** The editor agent of the shell; its server runs while the switch is on and a map is open in the editor. */
export function createEditorAgent({
  settingsPath,
  env,
  bundleDir,
  iconPath,
  version,
  send,
}: EditorAgentSetup): EditorAgent {
  const bridge = createAgentBridge(send);
  let listing: AgentListing | null = null;
  let serving = false;
  const lifetime = createEditorAgentLifetime({
    settings: {
      read: () => readEditorAgentSettings(settingsPath),
      write: (next) => writeEditorAgentSettings(settingsPath, next),
    },
    overrides: agentOverrides(env),
    async listen(ports) {
      listing ??= readAgentListing(join(bundleDir, EDITOR_AGENT_LISTING_FILE));
      const mcp: McpServer = {
        ...listing,
        version,
        // A call on a connection the stopping server has not dropped yet is not sent either.
        call: (name, args, signal) =>
          serving ? bridge.call(name, args, signal) : Promise.resolve(SWITCHED_OFF),
      };
      const server = await listenMcp((request) => answerMcp(mcp, request), ports);
      serving = true;
      return server;
    },
    stopCalls() {
      serving = false;
      bridge.stop(SWITCHED_OFF);
    },
    report: (problem, error) =>
      console.error(
        problem === 'notStarted'
          ? 'The editor agent server did not start:'
          : 'The editor agent switch was not remembered:',
        error instanceof Error ? error.message : error,
      ),
  });
  return { bridge, lifetime, claudeBundle: () => claudeDesktopBundle({ bundleDir, iconPath, version }) };
}
