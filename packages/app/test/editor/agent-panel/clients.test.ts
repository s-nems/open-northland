import { SERVER_NAME } from '@open-northland/editor-agent/tools';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AGENT_CLIENTS,
  AGENT_SERVER_NAME,
  type AgentClient,
  clientSetup,
} from '../../../src/editor/agent-panel/clients.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';

const ADDRESS = 'http://127.0.0.1:52847/mcp';
let words: EditorMessages['agent']['clients'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).agent.clients;
});

const codesOf = (client: AgentClient): readonly string[] =>
  clientSetup(client, ADDRESS, words).steps.flatMap((step) => (step.kind === 'code' ? [step.code] : []));

/** The server entry a client's JSON snippet holds. */
const jsonEntry = (client: AgentClient): unknown => {
  const json = codesOf(client).find((code) => code.startsWith('{'));
  return (JSON.parse(json ?? '{}') as { mcpServers?: Record<string, unknown> }).mcpServers?.[
    AGENT_SERVER_NAME
  ];
};

describe('clientSetup', () => {
  it('lists the server under the name it reports, at the address, for every client but Claude Desktop', () => {
    expect(AGENT_SERVER_NAME).toBe(SERVER_NAME);
    for (const { id } of AGENT_CLIENTS) {
      const codes = codesOf(id);
      if (id === 'claudeDesktop') {
        expect(codes).toEqual([]);
        expect(clientSetup(id, ADDRESS, words).steps[0]?.kind).toBe('save');
        continue;
      }
      expect(
        codes.some((code) => code.includes(ADDRESS)),
        id,
      ).toBe(true);
      if (id !== 'chatgpt' && id !== 'other') expect(codes.join('\n'), id).toContain(AGENT_SERVER_NAME);
    }
  });

  it('writes the key each client documents for a Streamable HTTP server', () => {
    expect(jsonEntry('cursor')).toEqual({ url: ADDRESS });
    expect(jsonEntry('vscode')).toEqual({ type: 'http', url: ADDRESS });
    expect(jsonEntry('windsurf')).toEqual({ serverUrl: ADDRESS });
    expect(jsonEntry('cline')).toEqual({ type: 'streamableHttp', url: ADDRESS });
    expect(codesOf('codex')).toEqual([`[mcp_servers.northland-editor]\nurl = "${ADDRESS}"`]);
    expect(codesOf('claudeCode')).toEqual([
      `claude mcp add --transport http --scope user northland-editor ${ADDRESS}`,
    ]);
  });

  it('ends a chat app with what to ask, a code editor or terminal tool with one line, and no other', () => {
    for (const { id, kind } of AGENT_CLIENTS) {
      const last = clientSetup(id, ADDRESS, words).steps.at(-1);
      if (kind === 'app')
        expect(last, id).toEqual({
          kind: 'ask',
          text: words.chat.ask,
          examples: words.chat.examples,
          ready: words.chat.ready,
        });
      else if (kind === 'other') expect(last?.text, id).not.toBe(words.thenAsk);
      else expect(last, id).toEqual({ kind: 'say', text: words.thenAsk });
    }
  });
});
