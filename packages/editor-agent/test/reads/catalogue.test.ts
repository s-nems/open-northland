import { describe, expect, it } from 'vitest';
import { MAX_QUERY_CHARS, searchCatalogueTool } from '../../src/reads/catalogue.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentPorts } from '../support/agent-map.js';

describe('search_catalogue', () => {
  it('refuses a query longer than any name or phrase it looks up', () => {
    const search = (query: string) => searchCatalogueTool(agentPorts(), createAgentSession(), { query });
    expect(search('w'.repeat(MAX_QUERY_CHARS)).isError).toBe(false);
    const long = search('w'.repeat(MAX_QUERY_CHARS + 1));
    expect(long.isError).toBe(true);
    expect(long.text).toContain(
      `badArgument  query: Too big: expected string to have <=${MAX_QUERY_CHARS} characters.`,
    );
  });
});
