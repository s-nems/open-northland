import { SERVER_NAME } from '@open-northland/editor-agent/tools';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AGENT_CLIENTS,
  AGENT_SERVER_NAME,
  type AgentClient,
  clientSetup,
} from '../../src/agent-panel/clients.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';

const ADDRESS = 'http://127.0.0.1:52847/mcp';
let words: EditorMessages['agent']['clients'];
beforeAll(async () => {
  words = (await loadEditorMessages('pol')).agent.clients;
});

const codesOf = (client: AgentClient): readonly string[] =>
  clientSetup(client, ADDRESS, words).steps.flatMap((step) => (step.kind === 'code' ? [step.code] : []));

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
});
