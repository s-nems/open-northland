import { describe, expect, it } from 'vitest';
import { largeScript } from '../../../editor/test/fixtures/rules.js';
import { DEFAULT_RESPONSE_CHARS } from '../../src/budget/index.js';
import { getProblems } from '../../src/reads/problems.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

const problems = (args: unknown, ports = agentPorts()) => getProblems(ports, createAgentSession(), args);

describe('get_problems', () => {
  it('counts first, then prints each row with its severity, check, sentence, subjects and fixes', async () => {
    const lines = (await problems({})).text.split('\n');
    expect(lines[1]).toBe('Problems of the whole map: 5 block play, 2 warnings, 1 to do, 0 intended.');
    expect(lines).toContain(
      '[warning] rules.placeOffMap: check.problems.rules.placeOffMap {"count":4,"subjects":4}',
    );
    expect(lines).toContain('  - main:a1 at 20,22; fix: place main:a1');
    expect(lines).toContain('  - main:r5; fix: rule main:r5 actions[2]');
    expect(lines).toContain('  - seat 2 in main; fix: seat 2');
  });

  it('keeps only findings about the scope named', async () => {
    const { text } = await problems({ scope: 's1' });
    expect(text.split('\n')[1]).toMatch(/^Problems of scope s1: /);
    expect(text).not.toContain('main:');
  });

  it('pages a long list by the budget', async () => {
    const ports = agentPorts(agentMapPort(agentModel(largeScript(), { subMaps: false })));
    const { text } = await problems({}, ports);
    expect(text.length).toBeLessThanOrEqual(DEFAULT_RESPONSE_CHARS);
    const cursor = /cursor "([^"]+)"/.exec(text)?.[1];
    expect(cursor).toBeDefined();
    const next = await problems({ cursor }, ports);
    expect(next.isError).toBe(false);
    expect(next.text.split('\n')[2]).not.toBe(text.split('\n')[2]);
  });
});
