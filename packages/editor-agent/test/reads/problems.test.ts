import { ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { largeScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import { DEFAULT_RESPONSE_CHARS } from '../../src/budget/index.js';
import { getProblems } from '../../src/reads/problems.js';
import { readScript } from '../../src/reads/script.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

/** A condition whose area is left empty, which the check names at its line. */
const EMPTY_AREA = { kind: 'groupInArea', group: 'gp200', area: null };
const WIN = { kind: 'winMatch', seat: 0 };
/** What starts the line of read_script's answer that holds a rule's JSON. */
const JSON_PREFIX = 'json ';

const problems = (args: unknown, ports = agentPorts()) => getProblems(ports, createAgentSession(), args);

describe('get_problems', () => {
  it('counts first, then prints each row with its severity, check, sentence, subjects and fixes', async () => {
    const lines = (await problems({})).text.split('\n');
    expect(lines[1]).toBe('Problems of the whole map: 6 block play, 3 warnings, 1 to do, 0 intended.');
    expect(lines).toContain(
      '[warning] rules.placeOffMap: check.problems.rules.placeOffMap {"count":4,"subjects":4}',
    );
    expect(lines).toContain('  - main:a1 at 20,22; fix: place main:a1');
    expect(lines).toContain('  - main:r5; fix: rule main:r5 actions[2]');
    expect(lines).toContain('  - seat 2 in main; fix: seat 2');
  });

  it.each([
    ['an interval', [{ kind: 'timePassed', seconds: 30 }, { kind: 'always' }, EMPTY_AREA], { every: 30 }, 1],
    ['a pause', [{ kind: 'always' }, EMPTY_AREA, { kind: 'timePassed', seconds: 30 }], { pause: 30 }, 1],
  ])(
    'indexes a condition of a rule repeating with %s as read_script prints it',
    async (_, conditions, repeat, at) => {
      const script = rulesScript();
      const [first, ...rest] = script.folders;
      const paced = { id: 'r9', active: true, require: 'all', repeat: true, conditions, actions: [WIN] };
      const folders = first === undefined ? [] : [{ ...first, rules: [...first.rules, paced] }, ...rest];
      const ports = agentPorts(agentMapPort(agentModel(ScriptDocument.parse({ ...script, folders }))));
      const { text } = await problems({}, ports);
      expect(text).toContain(`  - main:r9; fix: rule main:r9 conditions[${at}]`);
      const read = readScript(ports, createAgentSession(), { ids: ['r9'], detail: 'full' });
      const json = read.text.split('\n').find((line) => line.startsWith(JSON_PREFIX));
      const rule: { readonly repeat: unknown; readonly conditions: readonly unknown[] } = JSON.parse(
        json?.slice(JSON_PREFIX.length) ?? '{}',
      );
      expect(rule.repeat).toEqual(repeat);
      expect(rule.conditions[at]).toEqual(EMPTY_AREA);
    },
  );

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
