import { SERVER_NAME } from '@open-northland/editor-agent/tools';
import { beforeAll, describe, expect, it } from 'vitest';
import { AGENT_SERVER_NAME, connectionSnippets } from '../../../src/editor/agent-panel/snippets.js';
import { agentPanelView } from '../../../src/editor/agent-panel/view.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';

const PORT = 52847;
const MOVED_PORT = 52849;
let words: EditorMessages['agent'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).agent;
});

describe('agentPanelView', () => {
  it('in a browser offers no switch and says the desktop version has the connection', () => {
    expect(agentPanelView(null, words)).toEqual({
      state: 'web',
      switchedOn: null,
      name: 'Połączenie z agentem AI',
      notice:
        'Połączenie z agentem AI działa tylko w wersji gry na komputer. Zainstaluj ją, aby korzystać z AI.',
      address: null,
      snippets: [],
    });
  });

  it('switched off names its state and shows how to begin, without an address', () => {
    const view = agentPanelView({ enabled: false, port: null, defaultPort: PORT }, words);
    expect([view.state, view.switchedOn, view.name, view.address]).toEqual([
      'off',
      false,
      'Połączenie z agentem AI: wyłączone',
      null,
    ]);
    expect(view.notice).toMatch(/^Włącz/);
  });

  it('on gives the address and each client its configuration for it', () => {
    const view = agentPanelView({ enabled: true, port: PORT, defaultPort: PORT }, words);
    expect([view.state, view.switchedOn, view.name, view.notice]).toEqual([
      'on',
      true,
      'Połączenie z agentem AI: włączone',
      null,
    ]);
    expect(view.address).toBe(`http://127.0.0.1:${PORT}/mcp`);
    expect(view.snippets.map(({ client }) => client)).toEqual(['claudeCode', 'codex', 'cursor']);
  });

  it('on another port warns that clients set up earlier need the new address', () => {
    const view = agentPanelView({ enabled: true, port: MOVED_PORT, defaultPort: PORT }, words);
    expect(view.state).toBe('moved');
    expect(view.address).toBe(`http://127.0.0.1:${MOVED_PORT}/mcp`);
    expect(view.notice).toBe(
      `Port ${PORT} był zajęty, więc adres się zmienił. Klienci ustawieni wcześniej potrzebują nowego adresu.`,
    );
  });

  it('switched on without a server keeps the switch on and says why', () => {
    const taken = agentPanelView(
      { enabled: true, port: null, defaultPort: PORT, failed: 'portsTaken' },
      words,
    );
    expect([taken.state, taken.switchedOn, taken.address]).toEqual(['failed', true, null]);
    expect(taken.notice).toContain(`port ${PORT} i kolejne`);
    const broken = agentPanelView(
      { enabled: true, port: null, defaultPort: PORT, failed: 'notStarted' },
      words,
    );
    expect(broken.notice).toBe(words.notStarted);
  });
});

describe('connectionSnippets', () => {
  it('writes each client configuration in its documented shape, under the name the server reports', () => {
    expect(AGENT_SERVER_NAME).toBe(SERVER_NAME);
    const address = `http://127.0.0.1:${PORT}/mcp`;
    const [claude, codex, cursor] = connectionSnippets(address).map(({ code }) => code);
    expect(claude).toBe(`claude mcp add --transport http northland-editor ${address}`);
    expect(codex).toBe(`[mcp_servers.northland-editor]\nurl = "${address}"`);
    expect(JSON.parse(cursor ?? '')).toEqual({ mcpServers: { 'northland-editor': { url: address } } });
  });
});
