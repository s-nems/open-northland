import { type ActionLine, type Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { largeScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import { DEFAULT_RESPONSE_CHARS } from '../../src/budget/index.js';
import { readScript } from '../../src/reads/script.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

const read = (args: unknown, ports = agentPorts()) => readScript(ports, createAgentSession(), args);
const largePorts = () => agentPorts(agentMapPort(agentModel(largeScript(), { subMaps: false })));
const CURSOR = /Call again with cursor "([^"]+)"/;
/** A summary row starts with its rule's id and state. */
const RULE_ROW = /^(r\d+) \[/;

describe('read_script', () => {
  it('reads rules in full: the summary, the JSON to write back and the etag', () => {
    const reply = read({ scope: 'main', ids: ['r3', 'main:r4'], detail: 'full' });
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      2 rules match.
      main:f1 "Start" (1 of 3 rules match)
      main:r3 [off, repeat, pause 60s]: When seatDefeated seat=2, at most every 1 min: sendPeople people="Bjarni" (main:g1) point="Plaża" (main:p1), then switchOffRule rule=#2 (main:r2). Repeat.
      json {"id":"r3","folder":"f1","active":false,"visible":false,"skip":false,"require":"all","repeat":{"pause":60},"conditions":[{"kind":"seatDefeated","seat":2}],"actions":[{"kind":"sendPeople","people":"g1","point":"p1"},{"kind":"switchOffRule","rule":"r2"}]}
      etag 30311923eb74
      main:f2 "Koniec" (1 of 2 rules match)
      main:r4 [on, visible, objective main:t1]: When ruleLastHeld rule=#3 (main:r3): winMatch seat=0. Once.
      json {"id":"r4","folder":"f2","active":true,"visible":true,"objective":"t1","skip":false,"require":"all","repeat":false,"conditions":[{"kind":"ruleLastHeld","rule":"r3"}],"actions":[{"kind":"winMatch","seat":0}]}
      etag c0d108b6e93a"
    `);
  });

  it('marks the raw lines that continue an action row', () => {
    const script = rulesScript();
    const spawn: ActionLine = {
      kind: 'spawnPeople',
      seat: 1,
      tribe: 'viking',
      job: 'carrier',
      point: 'p1',
      people: 'g3',
      behavior: [],
      count: 5,
    };
    const rule: Rule = {
      id: 'r6',
      require: 'all',
      conditions: [],
      actions: [spawn, { kind: 'equipPeople', people: 'g3', good: 'mail' }],
    };
    const equipped = ScriptDocument.parse({
      ...script,
      groups: [...script.groups, { id: 'g3', kind: 'people', number: 201 }],
      folders: script.folders.map((folder) =>
        folder.id === 'f2' ? { ...folder, rules: [...folder.rules, rule] } : folder,
      ),
    });
    const ports = agentPorts(agentMapPort(agentModel(equipped, { subMaps: false })));
    expect(
      read({ ids: ['r6'], detail: 'full' }, ports)
        .text.split('\n')
        .at(-1),
    ).toBe('row: actions[1] continues actions[0]; edit them as one action');
  });

  it('groups summary rows under their folders', () => {
    const lines = read({ scope: 'main' }).text.split('\n');
    expect(lines.slice(1, 3)).toEqual(['5 rules.', 'main:f1 "Start" (3 rules)']);
    expect(lines).toContain('main:f2 "Koniec" (2 rules)');
  });

  it('reads every rule of a large script once across its pages, each page within the budget', () => {
    const ports = largePorts();
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const { text } = read(cursor === undefined ? {} : { cursor }, ports);
      expect(text.length).toBeLessThanOrEqual(DEFAULT_RESPONSE_CHARS);
      seen.push(...text.split('\n').flatMap((line) => RULE_ROW.exec(line)?.[1] ?? []));
      cursor = CURSOR.exec(text)?.[1];
      pages++;
    } while (cursor !== undefined);
    expect(pages).toBeGreaterThan(1);
    expect(seen).toEqual(largeScript().folders.flatMap((folder) => folder.rules.map((rule) => rule.id)));
  });

  it('says how to narrow a cut summary', () => {
    const last = read({}, largePorts()).text.split('\n').at(-1);
    expect(last).toMatch(
      /^\d+ more\. Call again with cursor "[^"]+", or narrow with folder, query, uses_of or ids\.$/,
    );
  });

  it('lists the rules naming a thing, and the plans that name it too', () => {
    const lines = read({ scope: 'main', uses_of: 'g1' }).text.split('\n');
    expect(lines[1]).toBe('2 rules match.');
    expect(lines[2]).toBe('Also named by the plan of seat 1 (read_players).');
    expect(lines.filter((line) => line.startsWith('main:r')).map((line) => line.split(' ')[0])).toEqual([
      'main:r2',
      'main:r3',
    ]);
  });

  it('ranks a query by the words a rule holds, any word matching', () => {
    const ids = read({ scope: 'main', query: 'weather switchOnRule' })
      .text.split('\n')
      .flatMap((line) => /^(main:r\d+) /.exec(line)?.[1] ?? []);
    expect(ids[0]).toBe('main:r5');
    expect(ids).toEqual(expect.arrayContaining(['main:r1', 'main:r2']));
  });

  it('refuses unknown ids with the nearest ones, and ids of another scope', () => {
    const reply = read({ scope: 'main', ids: ['r9', 's1:r1'] });
    expect(reply.isError).toBe(true);
    expect(reply.text.split('\n').slice(1)).toEqual([
      'Nothing was read.',
      'unknownId  "r9" is no rule id of this scope. Nearest: main:r5, main:r4, main:r3.',
      'otherScope  s1:r1 belongs to scope "s1", not "main". Call again with that scope.',
    ]);
  });

  it('refuses an unknown key, naming the keys it takes', () => {
    const reply = read({ scope: 'main', rules: ['r1'] });
    expect(reply).toEqual({
      isError: true,
      text: 'Nothing was read.\nunknownKey  unknown key "rules". Accepted keys: scope, ids, query, uses_of, folder, detail, cursor.',
    });
  });

  it('needs a scope on a map with sub-maps and prints bare ids on one without', () => {
    expect(read({}).text).toMatch(/^map "Dolina" \| rev 0\nscopeRequired {2}/);
    const ports = agentPorts(agentMapPort(agentModel(undefined, { subMaps: false })));
    expect(read({ ids: ['r4'] }, ports).text.split('\n')[3]).toMatch(/^r4 \[on, visible, objective t1\]/);
  });
});
