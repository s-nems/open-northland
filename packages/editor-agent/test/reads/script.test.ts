import { type ActionLine, type Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { largeScript, rulesScript } from '../../../editor/test/fixtures/rules.js';
import { DEFAULT_RESPONSE_CHARS } from '../../src/budget/index.js';
import { LABELS_ABOVE_RULES, readScript } from '../../src/reads/script.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

const read = (args: unknown, ports = agentPorts()) => readScript(ports, createAgentSession(), args);
const largePorts = () => agentPorts(agentMapPort(agentModel(largeScript(), { subMaps: false })));
const CURSOR = /Call again with cursor "([^"]+)"/;
/** A summary row starts with its rule's id and state. */
const RULE_ROW = /^(r\d+) \[/;

describe('read_script', () => {
  it('reads an empty ids or kinds list as no filter', () => {
    expect(read({ ids: [], kinds: [] }).text).toBe(read({}).text);
  });

  it('reads rules in full: the summary, the JSON to write back and the etag', () => {
    const reply = read({ scope: 'main', ids: ['r3', 'main:r4'], detail: 'full' });
    expect(reply.isError).toBe(false);
    expect(reply.text).toMatchInlineSnapshot(`
      "map "Dolina" | scope main | rev 0
      2 rules match.
      main:f1 "Start" (1 of 3 rules match)
      main:r3 [off, repeat, pause 60s]: When seatDefeated seat=2, at most every 1 min: sendGroup group="Bjarni" (main:gp200) destination="Plaża" (main:p1) (people), then switchOffRule rule=main:r2. Repeat.
      etag f36dcb3ebf51
      json {"id":"r3","folder":"f1","active":false,"visible":false,"skip":false,"require":"all","repeat":{"pause":60},"conditions":[{"kind":"seatDefeated","seat":2}],"actions":[{"kind":"sendGroup","group":"gp200","destination":"p1"},{"kind":"switchOffRule","rule":"r2"}]}
      main:f2 "Koniec" (1 of 2 rules match)
      main:r4 [on, visible, objective main:t1 "Witaj"]: When ruleLastHeld rule=main:r3: winMatch seat=0. Once.
      etag c0d108b6e93a
      json {"id":"r4","folder":"f2","active":true,"visible":true,"objective":"t1","skip":false,"require":"all","repeat":false,"conditions":[{"kind":"ruleLastHeld","rule":"r3"}],"actions":[{"kind":"winMatch","seat":0}]}"
    `);
  });

  it('marks the raw lines that continue an action row', () => {
    const script = rulesScript();
    const spawn: ActionLine = {
      kind: 'spawnPeople',
      seat: 1,
      figure: { profession: 'carrier' },
      point: 'p1',
      into: 'gp201',
      behavior: [],
      count: 5,
    };
    const rule: Rule = {
      id: 'r6',
      require: 'all',
      conditions: [],
      actions: [spawn, { kind: 'equipPeople', people: 'gp201', good: 'mail' }],
    };
    const equipped = ScriptDocument.parse({
      ...script,
      groups: [...script.groups, { id: 'gp201', kind: 'people' }],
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
      /^\d+ more\. Call again with cursor "[^"]+", or narrow with folder, kinds, state, query, uses_of or ids\.$/,
    );
  });

  it('lists the rules naming a thing as labels, and the plans that name it too', () => {
    const lines = read({ scope: 'main', uses_of: 'gp200' }).text.split('\n');
    expect(lines.slice(1, 4)).toEqual([
      '2 rules match.',
      'Also named by the plan of seat 1; read_players with seat reads a plan.',
      'Labels for uses_of: call again with ids and detail "summary" for sentences, or "full" for JSON and etags.',
    ]);
    expect(lines.filter((line) => line.startsWith('main:r'))).toEqual([
      'main:r2 [off]: when groupInArea -> openTribute, setSignal, switchOnRule',
      'main:r3 [off, repeat, pause 60s]: when seatDefeated -> sendGroup, switchOffRule',
    ]);
  });

  it("shows a rule's objective counter and countdown, and lists the rules naming a counter", () => {
    const base = rulesScript();
    const folders = base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => {
        if (rule.id === 'r2')
          return { ...rule, actions: [...rule.actions, { kind: 'addToCounter', counter: 'ct1', amount: 1 }] };
        if (rule.id === 'r4')
          return { ...rule, objectiveCounter: 'ct1', objectiveCountdown: { seconds: 120 } };
        return rule;
      }),
    }));
    const script = ScriptDocument.parse({ ...base, counters: [{ id: 'ct1', start: 0 }], folders });
    const ports = agentPorts(agentMapPort(agentModel(script, { subMaps: false })));

    const full = read({ scope: 'main', ids: ['r4'], detail: 'full' }, ports).text;
    const users = read({ scope: 'main', uses_of: 'ct1' }, ports).text.split('\n');

    expect(full).toContain(
      'r4 [on, visible, objective t1 "Witaj", objectiveCounter ct1, objectiveCountdown 120s]',
    );
    expect(full).toContain('"objective":"t1","objectiveCounter":"ct1","objectiveCountdown":{"seconds":120},');
    expect(users.filter((line) => /^r\d/.test(line)).map((line) => line.split(' ')[0])).toEqual(['r2', 'r4']);
  });

  it('answers a large unfiltered script as labels and says how to read sentences', () => {
    const lines = read({}, largePorts()).text.split('\n');
    expect(lines[2]).toBe(
      `Labels for more than ${LABELS_ABOVE_RULES} rules: call again with ids and detail "summary" for sentences, or "full" for JSON and etags.`,
    );
    expect(read({ detail: 'summary' }, largePorts()).text).not.toContain('Labels for');
  });

  it('reads a query word that names a line kind as that kind, every word required', () => {
    const lines = read({ scope: 'main', query: 'weather switchOnRule' }).text.split('\n');
    expect(lines.slice(1, 3)).toEqual([
      '1 rule matches.',
      'Query read as: "switchOnRule" the line kind switchOnRule; "weather" a word, in labels and texts first, then in sentences. A rule must hold every one.',
    ]);
    expect(lines.flatMap((line) => /^(main:r\d+) /.exec(line)?.[1] ?? [])).toEqual(['main:r5']);
  });

  it('prints each folder once under a ranked query, its rules in rank order and its count adding up', () => {
    const script = rulesScript();
    const win = [{ kind: 'winMatch', seat: 0 }] as const;
    const best: Rule = { id: 'r6', label: 'Alpha beta', require: 'all', conditions: [], actions: [...win] };
    const label: Rule = {
      id: 'r7',
      label: 'Alpha',
      require: 'all',
      conditions: [],
      actions: [{ kind: 'removeObject', point: 'p1' }],
    };
    const sentence: Rule = {
      id: 'r8',
      require: 'all',
      conditions: [],
      actions: [{ kind: 'sendGroup', group: 'gp200', destination: 'p1' }],
    };
    const ranked = ScriptDocument.parse({
      ...script,
      places: script.places.map((place) => (place.id === 'p1' ? { ...place, label: 'Beta' } : place)),
      groups: script.groups.map((group) => (group.id === 'gp200' ? { ...group, label: 'Alpha' } : group)),
      folders: [
        { id: 'f1', label: 'One', rules: [label] },
        { id: 'f2', label: 'Two', rules: [best, sentence] },
      ],
    });
    const ports = agentPorts(agentMapPort(agentModel(ranked, { subMaps: false })));
    const lines = read({ query: 'alpha beta', detail: 'labels' }, ports).text.split('\n');
    expect(lines.filter((line) => /^(f\d|r\d)/.test(line))).toEqual([
      'f2 "Two" (2 of 2 rules match)',
      'r6 [off] "Alpha beta": winMatch',
      'r8 [off]: sendGroup',
      'f1 "One" (1 of 1 rules match)',
      'r7 [off] "Alpha": removeObject',
    ]);
  });

  it('reads an id in a query as the rules naming it, and offers the nearest rules when none holds all', () => {
    const lines = read({ scope: 'main', query: 'gp200 tribute', detail: 'labels' }).text.split('\n');
    expect(lines[2]).toBe(
      'Query read as: "gp200" an id, the rules naming it; "tribute" a word, in labels and texts first, then in sentences. A rule must hold every one.',
    );
    expect(lines.flatMap((line) => /^(main:r\d+) /.exec(line)?.[1] ?? [])).toEqual(['main:r2']);
    const near = read({ scope: 'main', query: 'switchOffRule winMatch' }).text.split('\n');
    expect(near[3]).toBe('No rule holds all 2: the nearest follow, those holding the most first.');
  });

  it('filters by line kinds and by the fields one line holds, refusing unknown kinds and fields', () => {
    const ids = (args: object) =>
      read({ scope: 'main', ...args })
        .text.split('\n')
        .flatMap((line) => /^(main:r\d+) /.exec(line)?.[1] ?? []);
    expect(ids({ kinds: ['switchOnRule', 'winMatch'] })).toEqual([
      'main:r1',
      'main:r2',
      'main:r4',
      'main:r5',
    ]);
    expect(ids({ kinds: ['setSignal'], where: { seat: 1 } })).toEqual(['main:r2']);
    expect(ids({ kinds: ['setSignal'], where: { seat: { not: 1 } } })).toEqual([]);
    expect(ids({ where: { rule: 'r2' } })).toEqual(['main:r1', 'main:r3']);
    const refused = read({ scope: 'main', kinds: ['spawnPeeple'], where: { sat: 1 } });
    expect(refused.isError).toBe(true);
    expect(refused.text.split('\n').slice(2)).toEqual([
      'unknownKind  "spawnPeeple" is no line kind. Nearest: spawnPeople, spawnVehicle, spawnFish.',
      'unknownField  where "sat" is no field of any line kind. Nearest: seat, countedSeat, vehicleType.',
    ]);
  });

  it('reads a where id as the answers print it and a number written as a string, refusing what no line holds', () => {
    const ids = (where: object) =>
      read({ scope: 'main', where })
        .text.split('\n')
        .flatMap((line) => /^(main:r\d+) /.exec(line)?.[1] ?? []);
    expect(ids({ rule: 'main:r2' })).toEqual(['main:r1', 'main:r3']);
    expect(ids({ rule: { not: 'main:r2' } })).toEqual(['main:r2', 'main:r4', 'main:r5']);
    expect(ids({ group: 'main:gp2*' })).toEqual(['main:r2', 'main:r3']);
    expect(ids({ signal: 'sg1', seat: '1' })).toEqual(['main:r2']);
    const refused = read({ scope: 'main', where: { rule: 's1:r1', seat: 'one', point: 'Plaża' } });
    expect(refused.isError).toBe(true);
    expect(refused.text.split('\n').slice(2)).toEqual([
      'otherScope  where "rule": s1:r1 belongs to scope "s1", not "main". Call again with that scope.',
      expect.stringMatching(
        /^badArgument {2}where "seat" got "one", which no line holds there\. It takes seat: a seat 0\.\.\d+; /,
      ),
      expect.stringMatching(
        /^badArgument {2}where "point" got "Plaża", which no line holds there\. It takes point: a point id "p<n>"/,
      ),
    ]);
    expect(read({ where: { seat: [1] } }).text).toContain(
      'badArgument  where.seat: a where value is a string, a number or true/false',
    );
  });

  it('matches kinds and where against the lines the JSON prints, the pacing folded into repeat', () => {
    const ids = (args: object) =>
      read({ scope: 'main', detail: 'labels', ...args })
        .text.split('\n')
        .flatMap((line) => /^(main:r\d+) /.exec(line)?.[1] ?? []);
    expect(ids({ kinds: ['timePassed'] })).toEqual(['main:r5']);
    expect(ids({ where: { seconds: 60 } })).toEqual([]);
    expect(read({ scope: 'main', ids: ['r3'], fields: ['seat'] }).text).toContain(
      'main:r3: conditions[0] seatDefeated seat 2',
    );
  });

  it("filters by a rule's own fields", () => {
    const ids = (state: object) =>
      read({ scope: 'main', state, detail: 'labels' })
        .text.split('\n')
        .flatMap((line) => /^(main:r\d+) /.exec(line)?.[1] ?? []);
    expect(ids({ objective: true })).toEqual(['main:r4']);
    expect(ids({ active: false })).toEqual(['main:r2', 'main:r3']);
    expect(ids({ repeat: true, active: false })).toEqual(['main:r3']);
  });

  it('names the sibling kinds a kinds filter missed, and what a seat means in them', () => {
    const script = rulesScript();
    const ship: Rule = {
      id: 'r7',
      require: 'all',
      conditions: [],
      actions: [
        {
          kind: 'spawnVehicle',
          seat: 1,
          tribe: 'viking',
          vehicleType: 'ship_small',
          point: 'p1',
          into: 'none',
          withCaptain: true,
        },
      ],
    };
    const spawning = ScriptDocument.parse({
      ...script,
      folders: script.folders.map((folder) =>
        folder.id === 'f2' ? { ...folder, rules: [...folder.rules, ship] } : folder,
      ),
    });
    const ports = agentPorts(agentMapPort(agentModel(spawning, { subMaps: false })));
    expect(
      read({ kinds: ['spawnPeople'], where: { seat: 1 } }, ports)
        .text.split('\n')
        .slice(1),
    ).toEqual([
      '0 rules match.',
      '0 rules of spawnPeople; 1 rule matches with kind spawnVehicle.',
      '"seat" in spawnPeople: the seat that owns what the line places.',
      '"seat" in spawnVehicle: the seat that owns what the line places.',
    ]);
  });

  it('lists the rules of the same line kinds as a rule, with the values each sets otherwise', () => {
    const script = rulesScript();
    const copy: Rule = {
      id: 'r7',
      label: 'Kopia',
      require: 'all',
      repeat: true,
      conditions: [
        { kind: 'seatDefeated', seat: 1 },
        { kind: 'timePassed', seconds: 60 },
      ],
      actions: [
        { kind: 'sendGroup', group: 'gp200', destination: 'p1' },
        { kind: 'switchOffRule', rule: 'r1' },
      ],
    };
    const copied = ScriptDocument.parse({
      ...script,
      folders: script.folders.map((folder) =>
        folder.id === 'f2' ? { ...folder, rules: [...folder.rules, copy] } : folder,
      ),
    });
    const ports = agentPorts(agentMapPort(agentModel(copied, { subMaps: false })));
    expect(read({ similar_to: 'r3' }, ports).text.split('\n').slice(1)).toEqual([
      '2 rules match.',
      'Rules with the line kinds of r3 in order; each row names the values it sets otherwise than r3 (ids by their own prefix, other fields by name).',
      'f1 "Start" (1 of 3 rules match)',
      'r3 [off, repeat, pause 60s]: when seatDefeated -> sendGroup, switchOffRule (compared)',
      'f2 "Koniec" (1 of 3 rules match)',
      'r7 "Kopia": label none->"Kopia", seat 2->1, r2->r1',
    ]);
    expect(
      read({ similar_to: 'r3', fields: ['destination', 'seat'] }, ports)
        .text.split('\n')
        .slice(2),
    ).toEqual([
      'Each rule with the destination, seat of its lines, by index in its JSON.',
      'f1 "Start" (1 of 3 rules match)',
      'r3: conditions[0] seatDefeated seat 2; actions[0] sendGroup destination p1',
      'f2 "Koniec" (1 of 3 rules match)',
      'r7 "Kopia": conditions[0] seatDefeated seat 1; actions[0] sendGroup destination p1',
    ]);
    expect(read({ similar_to: 'r3', kinds: ['sendGroup'], fields: ['destination'] }, ports).text).toContain(
      'r7 "Kopia": actions[0] sendGroup destination p1',
    );
    expect(read({ fields: ['pont'] }, ports).text).toContain(
      'unknownField  fields "pont" is no field of any line kind. Nearest: point',
    );
  });

  it('refuses a cursor of another call', () => {
    const ports = largePorts();
    const cursor = CURSOR.exec(read({}, ports).text)?.[1];
    const other = read({ cursor, detail: 'summary' }, ports);
    expect(other.isError).toBe(true);
    expect(other.text).toContain('otherCursor  cursor "');
    expect(other.text).toContain('Start the query again without cursor.');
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

  it('refuses an id of another kind with the call that reads it, and a scope the map lacks', () => {
    const reply = read({ scope: 'main', ids: ['p1'] });
    expect(reply.text.split('\n').at(-1)).toBe(
      'otherKind  "p1" is a point, not a rule; find_things ids reads it.',
    );
    const ports = agentPorts(agentMapPort(agentModel(undefined, { subMaps: false })));
    expect(
      read({ ids: ['s3:r1'] }, ports)
        .text.split('\n')
        .at(-1),
    ).toBe('unknownScope  got "s3:r1". This map has no sub-maps: write ids bare, "r1".');
    expect(
      read({ scope: 'main', ids: ['s3:r1'] })
        .text.split('\n')
        .at(-1),
    ).toBe('unknownScope  got "s3:r1"; the map has no scope "s3". Scopes: "main", "s1".');
  });

  it('refuses an unknown key, naming the keys it takes', () => {
    const reply = read({ scope: 'main', rules: ['r1'] });
    expect(reply).toEqual({
      isError: true,
      text: 'map "Dolina" | rev 0\nNothing was read.\nunknownKey  unknown key "rules". Accepted keys: scope, ids, folder, kinds, where, state, similar_to, fields, uses_of, query, detail, cursor.\nRead search_catalogue concepts "filters", "details" for what each argument takes.',
    });
  });

  it('reads the main map where a map with sub-maps names no scope, and prints bare ids on one without', () => {
    expect(read({}).text).toMatch(/^map "Dolina" \| scope main \| rev 0\n/);
    const ports = agentPorts(agentMapPort(agentModel(undefined, { subMaps: false })));
    expect(read({ ids: ['r4'] }, ports).text.split('\n')[3]).toMatch(
      /^r4 \[on, visible, objective t1 "Witaj"\]/,
    );
  });
});
