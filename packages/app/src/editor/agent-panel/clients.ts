import type { EditorMessages } from '../../i18n/editor/index.js';

/** The name a client lists the server under; the server reports the same (`SERVER_NAME` of
 *  `@open-northland/editor-agent/tools`, which the editor's first download does not load). */
export const AGENT_SERVER_NAME = 'northland-editor';
const LOOPBACK_ADDRESS = '127.0.0.1';
const MCP_PATH = '/mcp';
const JSON_INDENT = 2;

/** The address the shell's server answers at. */
export const agentAddress = (port: number): string => `http://${LOOPBACK_ADDRESS}:${port}${MCP_PATH}`;

/** Where a client runs: a desktop chat app, a code editor, a terminal, or any other MCP client. */
export type AgentClientKind = 'app' | 'editor' | 'terminal' | 'other';

/** The clients the panel gives steps for. Each one's configuration follows its own documentation for
 *  a local Streamable HTTP server; Claude Desktop runs local servers over stdio only and takes the
 *  shell's extension instead. */
export type AgentClient =
  | 'claudeDesktop'
  | 'chatgpt'
  | 'cursor'
  | 'vscode'
  | 'windsurf'
  | 'jetbrains'
  | 'cline'
  | 'trae'
  | 'claudeCode'
  | 'codex'
  | 'gemini'
  | 'qwen'
  | 'opencode'
  | 'other';

export interface AgentClientEntry {
  readonly id: AgentClient;
  readonly kind: AgentClientKind;
  /** The product's own name, never translated; null for the translated „other client”. */
  readonly name: string | null;
}

/** The picker's order: by kind, the most used first within a kind. */
export const AGENT_CLIENTS: readonly AgentClientEntry[] = [
  { id: 'claudeDesktop', kind: 'app', name: 'Claude Desktop' },
  { id: 'chatgpt', kind: 'app', name: 'ChatGPT' },
  { id: 'cursor', kind: 'editor', name: 'Cursor' },
  { id: 'vscode', kind: 'editor', name: 'VS Code' },
  { id: 'windsurf', kind: 'editor', name: 'Windsurf' },
  { id: 'jetbrains', kind: 'editor', name: 'JetBrains' },
  { id: 'cline', kind: 'editor', name: 'Cline' },
  { id: 'trae', kind: 'editor', name: 'Trae' },
  { id: 'claudeCode', kind: 'terminal', name: 'Claude Code' },
  { id: 'codex', kind: 'terminal', name: 'Codex CLI' },
  { id: 'gemini', kind: 'terminal', name: 'Gemini CLI' },
  { id: 'qwen', kind: 'terminal', name: 'Qwen Code' },
  { id: 'opencode', kind: 'terminal', name: 'opencode' },
  { id: 'other', kind: 'other', name: null },
];

export const AGENT_CLIENT_KINDS: readonly AgentClientKind[] = ['app', 'editor', 'terminal', 'other'];

/** The client a player who never picked one sees: the one a player without a terminal can use. */
export const DEFAULT_AGENT_CLIENT: AgentClient = 'claudeDesktop';

export function isAgentClient(value: unknown): value is AgentClient {
  return AGENT_CLIENTS.some(({ id }) => id === value);
}

/** One numbered step of a client's setup: a sentence, a sentence with what to paste, the button that
 *  saves the Claude Desktop extension, or what to ask a chat app once it is connected. */
export type ClientStep =
  | { readonly kind: 'say'; readonly text: string; readonly warning?: string }
  | { readonly kind: 'code'; readonly text: string; readonly code: string }
  | { readonly kind: 'save'; readonly text: string }
  | {
      readonly kind: 'ask';
      readonly text: string;
      readonly examples: readonly string[];
      readonly ready: string;
    };

/** A client's setup: its steps, and a line of what to know after them, if any. */
export interface ClientSetup {
  readonly steps: readonly ClientStep[];
  readonly note: string | null;
}

const say = (text: string): ClientStep => ({ kind: 'say', text });
const code = (text: string, pasted: string): ClientStep => ({ kind: 'code', text, code: pasted });
/** A chat app's last step: a player who only chats would otherwise not know what to do next. */
const ask = ({ chat }: EditorMessages['agent']['clients']): ClientStep => ({
  kind: 'ask',
  text: chat.ask,
  examples: chat.examples,
  ready: chat.ready,
});

/** A JSON file's `mcpServers` entry for the server, in the shape `entry` gives. */
const mcpServers = (entry: Readonly<Record<string, string>>): string =>
  JSON.stringify({ mcpServers: { [AGENT_SERVER_NAME]: entry } }, null, JSON_INDENT);

/** What the player does in `client` to reach the server at `address`, and for a code editor or a
 *  terminal tool a last line that the agent is ready for questions. Snippets are code, never translated. */
export function clientSetup(
  client: AgentClient,
  address: string,
  words: EditorMessages['agent']['clients'],
): ClientSetup {
  const setup = connectSteps(client, address, words);
  const kind = AGENT_CLIENTS.find(({ id }) => id === client)?.kind;
  return kind === 'editor' || kind === 'terminal'
    ? { ...setup, steps: [...setup.steps, say(words.thenAsk)] }
    : setup;
}

function connectSteps(
  client: AgentClient,
  address: string,
  words: EditorMessages['agent']['clients'],
): ClientSetup {
  switch (client) {
    case 'claudeDesktop': {
      const own = words.claudeDesktop;
      return {
        steps: [
          { kind: 'save', text: own.save },
          say(own.settings),
          // Where players went wrong: the sidebar's other entries take the file as an attachment.
          { kind: 'say', text: own.desktopApp, warning: own.warning },
          ...[own.manage, own.drop, own.confirm].map(say),
          ask(words),
        ],
        note: own.alternative,
      };
    }
    case 'chatgpt': {
      const own = words.chatgpt;
      return {
        steps: [say(own.open), code(own.add, address), say(own.save), ask(words)],
        note: own.note,
      };
    }
    case 'cursor': {
      const own = words.cursor;
      return {
        steps: [say(own.open), code(own.paste, mcpServers({ url: address })), say(own.enable)],
        note: null,
      };
    }
    case 'vscode': {
      const own = words.vscode;
      const entry = mcpServers({ type: 'http', url: address });
      return { steps: [say(own.open), code(own.paste, entry), say(own.agent)], note: null };
    }
    case 'windsurf': {
      const own = words.windsurf;
      const entry = mcpServers({ serverUrl: address });
      return { steps: [say(own.open), code(own.paste, entry), say(own.refresh)], note: null };
    }
    case 'jetbrains': {
      const own = words.jetbrains;
      const entry = mcpServers({ url: address });
      return { steps: [say(own.open), code(own.paste, entry), say(own.apply)], note: own.note };
    }
    case 'cline': {
      const own = words.cline;
      const entry = mcpServers({ type: 'streamableHttp', url: address });
      return { steps: [say(own.open), code(own.paste, entry)], note: own.note };
    }
    case 'trae': {
      const own = words.trae;
      return {
        steps: [say(own.open), code(own.paste, mcpServers({ url: address })), say(own.confirm)],
        note: null,
      };
    }
    case 'claudeCode': {
      const own = words.claudeCode;
      const command = `claude mcp add --transport http --scope user ${AGENT_SERVER_NAME} ${address}`;
      return { steps: [code(own.run, command), say(own.check)], note: null };
    }
    case 'codex': {
      const own = words.codex;
      const entry = `[mcp_servers.${AGENT_SERVER_NAME}]\nurl = "${address}"`;
      return { steps: [code(own.paste, entry), say(own.check)], note: own.note };
    }
    case 'gemini': {
      const own = words.gemini;
      const command = `gemini mcp add --transport http --scope user ${AGENT_SERVER_NAME} ${address}`;
      return { steps: [code(own.run, command), say(own.check)], note: null };
    }
    case 'qwen': {
      const own = words.qwen;
      const command = `qwen mcp add --transport http ${AGENT_SERVER_NAME} ${address}`;
      return { steps: [code(own.run, command), say(own.check)], note: null };
    }
    case 'opencode': {
      const own = words.opencode;
      const command = `opencode mcp add ${AGENT_SERVER_NAME} --url ${address} --global`;
      return { steps: [code(own.run, command), say(own.check)], note: null };
    }
    case 'other': {
      const own = words.other;
      return {
        steps: [code(own.address, address), code(own.json, mcpServers({ url: address }))],
        note: own.note,
      };
    }
  }
}
