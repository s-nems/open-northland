import { ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { largeScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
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
    const firstRow = (answer: string) => answer.split('\n').find((line) => line.startsWith('['));
    expect(firstRow(next.text)).not.toBe(firstRow(text));
  });

  it('names the texts a language misses and paths into a plan as JSON counts them', async () => {
    const script = rulesScript();
    const uncapped = ScriptDocument.parse({
      ...script,
      computer: script.computer.map((plan) => ({
        ...plan,
        tasks: [
          { kind: 'defend', weight: 1, condition: 'always', area: 'a2', soldiers: { min: 2 } },
          ...plan.tasks,
        ],
      })),
    });
    const model = agentModel(uncapped);
    const texts = TextsDocument.parse({
      ...model.main.texts,
      texts: { t1: { pol: 'Witaj' }, t2: { pol: 'Bywaj', eng: 'Bye' } },
    });
    model.setDocument(null, 'texts', texts, ['texts']);
    const lines = (await problems({}, agentPorts(agentMapPort(model)))).text.split('\n');
    expect(lines[2]).toBe('Indexes count from 0, as in the JSON you write.');
    expect(lines.find((line) => line.includes('players.defendWithoutCap:'))).toContain('"task":"tasks[0]"');
    expect(lines).toContain(
      "  - the map in main; fix: write eng for the map's title, subMapTitle of s1, main:t1, s1:t1 (only texts the player sees count: search_catalogue concept texts)",
    );
    expect(lines).toContain('  - seat 1 in main; fix: seat 1 plan at tasks[0].soldiers.max');
  });
});
