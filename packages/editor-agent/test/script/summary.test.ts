import { type ActionLine, type Rule, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import { ruleLabels, ruleReading, ruleSummary } from '../../src/script/summary.js';
import { agentModel, agentPorts, FILES, withFilms } from '../support/agent-map.js';

const stance = (from: number, to: number): ActionLine => ({ kind: 'setStance', from, to, stance: 'enemy' });

/** Rules beside the fixture's: an interval, people with their equipment, a building by its level and a
 *  trip to the sub-map; a skipped rule naming a place the map lacks, with an attitude both ways. */
const MORE: readonly Rule[] = [
  {
    id: 'r6',
    label: 'Fala',
    active: true,
    require: 'all',
    conditions: [
      { kind: 'timePassed', seconds: 300 },
      { kind: 'seatDefeated', seat: 2 },
    ],
    actions: [
      {
        kind: 'spawnPeople',
        seat: 1,
        figure: { profession: 'carrier' },
        point: 'p1',
        into: 'gp201',
        behavior: [],
        count: 5,
      },
      { kind: 'equipPeople', people: 'gp201', good: 'mail' },
      {
        kind: 'spawnBuilding',
        seat: 1,
        houseType: 'viking hq',
        set: 'viking',
        stage: 2,
        built: true,
        point: 'p1',
        into: 'gb300',
      },
      { kind: 'travelToMap', map: 's1' },
    ],
    repeat: true,
  },
  {
    id: 'r7',
    skip: true,
    require: 'all',
    conditions: [{ kind: 'groupInArea', group: 'gp200', area: 'a9' }],
    actions: [stance(0, 2), stance(2, 0)],
  },
];

function goldenScript(): ScriptDocument {
  const script = rulesScript();
  return ScriptDocument.parse({
    ...script,
    groups: [...script.groups, { id: 'gp201', kind: 'people' }],
    folders: script.folders.map((folder) =>
      folder.id === 'f2' ? { ...folder, rules: [...folder.rules, ...MORE] } : folder,
    ),
  });
}

const summaries = (subMaps: boolean): readonly string[] => {
  const model = agentModel(goldenScript(), { subMaps });
  const reading = ruleReading(agentPorts(), model, null);
  return model.main.script.folders.flatMap((folder) =>
    folder.rules.map((rule) => ruleSummary(rule, reading)),
  );
};

describe('the rule summary', () => {
  it('reads each rule as its state and its sentence, each thing named followed by its id', () => {
    expect(summaries(true)).toEqual([
      'main:r1 [on] "Odprawa": At start: showPage page="Strona 1" (main:pg1) seat=20 (every player) ("seat": "every") (off), then revealArea seat=0 area=the whole map (wholeMap), then switchOnRule rule=main:r2. Once.',
      'main:r2 [off]: When groupInArea group="Bjarni" (main:gp200) area="Wioska" (main:a1) (people): openTribute tribute=no. 1 (main:tr1) from=0 to=1 text="Witaj" (main:t1), then setSignal seat=1 signal="Atak" (main:sg1) (on), then switchOnRule rule=main:r3. Once.',
      'main:r3 [off, repeat, pause 60s]: When seatDefeated seat=2, at most every 1 min: sendGroup group="Bjarni" (main:gp200) destination="Plaża" (main:p1) (people), then switchOffRule rule=main:r2. Repeat.',
      'main:r4 [on, visible, objective main:t1 "Witaj"]: When ruleLastHeld rule=main:r3: winMatch seat=0. Once.',
      'main:r5 [on]: On switch: setWeather square=40, 42 (whole map) (main:sq1) density=50% ("density": 5000) (snow), then switchOnRule rule=main:r5, then sendGroup group=0 (untagged people) ("group": "untaggedPeople") destination=… (peopleNowhere). Once.',
      'main:r6 [on, repeat 300s] "Fala": Every 5 min, when seatDefeated seat=2: spawnPeople seat=1 figure=carrier point="Plaża" (main:p1) into=no. 201 (main:gp201) count=5 equipment=mail, then spawnBuilding seat=1 houseType=viking hq point="Plaża" (main:p1) into=no. 300 (main:gb300) (on), then travelToMap map="Jaskinia" (s1) (subMap). Repeat.',
      'main:r7 [off, skip]: When groupInArea group="Bjarni" (main:gp200) area=main:a9 (people): bothWays from=0 to=2 stance=enemy. Once.',
    ]);
  });

  it('prints bare ids on a map without sub-maps', () => {
    expect(summaries(false)[3]).toBe(
      'r4 [on, visible, objective t1 "Witaj"]: When ruleLastHeld rule=r3: winMatch seat=0. Once.',
    );
  });

  it('writes a run of alike actions once: identical ones counted, near ones with the values that differ', () => {
    const text = (seat: number, infoLine: number): ActionLine => ({
      kind: 'showInfoText',
      seat,
      infoLine,
      text: 't1',
    });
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
      id: 'r8',
      require: 'all',
      conditions: [],
      actions: [spawn, spawn, spawn, text(0, 0), text(1, 1), text(2, 2), stance(0, 1)],
    };
    const model = agentModel(goldenScript(), { subMaps: false });
    const summary = ruleSummary(rule, ruleReading(agentPorts(), model, null));
    expect(summary).toContain(': actions[0..2]: 3 × spawnPeople seat=1 figure=carrier');
    expect(summary).toContain(
      'actions[3..5]: 3 × showInfoText seat={seat} infoLine={infoLine} text="Witaj" (t1) (seat) ({seat} | {infoLine}: 0 | 1 ("infoLine": 0); 1 | 2 ("infoLine": 1); 2 | 3 ("infoLine": 2))',
    );
    expect(summary).toContain('then setStance from=0 to=1 stance=enemy. Once.');
  });

  it('names the bits of a mask no trait names as the JSON writes them, with what is known of them', () => {
    const rule: Rule = {
      id: 'r9',
      require: 'all',
      conditions: [],
      actions: [
        {
          kind: 'spawnPeople',
          seat: 1,
          figure: { profession: 'carrier' },
          point: 'p1',
          into: 'gp201',
          behavior: ['passive', 'bit10', 'bit12'],
          count: 1,
        },
      ],
    };
    const model = agentModel(goldenScript(), { subMaps: false });
    const summary = ruleSummary(rule, ruleReading(agentPorts(), model, null));
    expect(summary).toContain(
      'bit10, bit12 (no trait name: the game keeps it as written, what it does is not known)',
    );
    expect(summary).not.toContain('5120');
  });

  it('gives the stored value after a number the sentence counts otherwise, and after a named seat', () => {
    const rule: Rule = {
      id: 'r8',
      require: 'all',
      conditions: [],
      actions: [
        { kind: 'setBuildingLevel', buildings: 'gb300', level: 0 },
        { kind: 'clearInfoLine', seat: 'every', infoLine: 0 },
      ],
    };
    const model = agentModel(goldenScript(), { subMaps: false });
    const summary = ruleSummary(rule, ruleReading(agentPorts(), model, null));
    expect(summary).toContain('level=1 ("level": 0)');
    expect(summary).toMatch(/seat=\S+ \(every player\) \("seat": "every"\)/);
  });

  it('reads a peaceful march by its own sentence, and vehicles sent to a point as ever', () => {
    const send = (group: 'gp200' | 'untaggedVehicles'): ActionLine => ({
      kind: 'sendGroup',
      group,
      destination: 'p1',
      peaceful: true,
    });
    const rule: Rule = { id: 'r8', require: 'all', conditions: [], actions: [send('gp200')] };
    const reading = ruleReading(agentPorts(), agentModel(goldenScript(), { subMaps: false }), null);
    expect(ruleSummary(rule, reading)).toContain('(p1) (peoplePeaceful)');
    expect(ruleSummary({ ...rule, actions: [send('untaggedVehicles')] }, reading)).toContain(
      '(p1) (vehicles)',
    );
  });

  it('names a film a line plays by its label, else its kind and place among the files, then its id', () => {
    const play = (film: string): ActionLine => ({ kind: 'playVideo', seat: 'every', film });
    const rule: Rule = {
      id: 'r8',
      require: 'all',
      conditions: [],
      actions: [play(FILES.film), play(FILES.unnamedFilm)],
    };
    const model = withFilms(agentModel(goldenScript(), { subMaps: false }));
    const summary = ruleSummary(rule, ruleReading(agentPorts(), model, null));
    expect(summary).toContain(`film="Intro" (${FILES.film})`);
    expect(summary).toContain(`film="film no. 4" (${FILES.unnamedFilm})`);
  });

  it('reads a divider as one, and a rule a never condition blocks as never firing', () => {
    const divider: Rule = {
      id: 'r8',
      label: '--- Koniec ---',
      require: 'all',
      conditions: [{ kind: 'never' }],
      actions: [],
    };
    const blocked: Rule = {
      id: 'r9',
      require: 'all',
      conditions: [{ kind: 'never' }, { kind: 'seatDefeated', seat: 2 }],
      actions: [{ kind: 'winMatch', seat: 0 }],
    };
    const script = rulesScript();
    const model = agentModel(
      ScriptDocument.parse({
        ...script,
        folders: [...script.folders, { id: 'f3', rules: [divider, blocked] }],
      }),
      { subMaps: false },
    );
    const reading = ruleReading(agentPorts(), model, null);
    expect(ruleSummary(divider, reading)).toBe('r8 [off] "--- Koniec ---": A divider.');
    expect(ruleLabels(divider, reading)).toBe('r8 [off] "--- Koniec ---": divider');
    expect(ruleSummary(blocked, reading)).toBe('r9 [off]: Never: winMatch seat=0.');
    expect(ruleLabels(blocked, reading)).toBe(
      'r9 [off]: never fires, though judging seatDefeated -> winMatch',
    );
  });

  it('opens a labels line on the trigger the sentence reads, whatever conditions always or never hold', () => {
    const win = [{ kind: 'winMatch', seat: 0 }] as const;
    const time = { kind: 'timePassed', seconds: 60 } as const;
    const defeated = { kind: 'seatDefeated', seat: 2 } as const;
    const rules: readonly Rule[] = [
      { id: 'r8', active: true, require: 'any', conditions: [], actions: [...win] },
      { id: 'r9', active: true, require: 'any', conditions: [time, { kind: 'always' }], actions: [...win] },
      { id: 'r10', active: true, require: 'none', conditions: [], actions: [...win] },
      { id: 'r11', active: true, require: 'none', conditions: [{ kind: 'always' }], actions: [...win] },
      { id: 'r12', active: true, require: 'none', conditions: [{ kind: 'never' }], actions: [...win] },
      {
        id: 'r13',
        active: true,
        require: 'half',
        conditions: [{ kind: 'always' }, defeated],
        actions: [...win],
      },
      { id: 'r14', active: true, require: 'half', conditions: [{ kind: 'never' }], actions: [...win] },
    ];
    const script = rulesScript();
    const model = agentModel(
      ScriptDocument.parse({ ...script, folders: [...script.folders, { id: 'f3', rules }] }),
      {
        subMaps: false,
      },
    );
    const reading = ruleReading(agentPorts(), model, null);
    const labels = rules.map((rule) => [ruleLabels(rule, reading), ruleSummary(rule, reading)]);
    expect(labels).toEqual([
      ['r8 [on]: never fires -> winMatch', 'r8 [on]: Never: winMatch seat=0.'],
      ['r9 [on]: at start -> winMatch', 'r9 [on]: At start: winMatch seat=0. Once.'],
      ['r10 [on]: winMatch', 'r10 [on]: At start: winMatch seat=0. Once.'],
      ['r11 [on]: never fires -> winMatch', 'r11 [on]: Never: winMatch seat=0.'],
      ['r12 [on]: at start -> winMatch', 'r12 [on]: At start: winMatch seat=0. Once.'],
      [
        'r13 [on]: when half of always, seatDefeated -> winMatch',
        'r13 [on]: When half of: always; seatDefeated seat=2; then winMatch seat=0. Once.',
      ],
      ['r14 [on]: never fires -> winMatch', 'r14 [on]: Never: winMatch seat=0.'],
    ]);
  });

  it('reads a rule as labels: its state, label and the kinds of its lines with their counts', () => {
    const model = agentModel(goldenScript(), { subMaps: false });
    const reading = ruleReading(agentPorts(), model, null);
    const labels = model.main.script.folders.flatMap((folder) =>
      folder.rules.map((rule) => ruleLabels(rule, reading)),
    );
    expect(labels).toEqual([
      'r1 [on] "Odprawa": at start -> showPage, revealArea, switchOnRule',
      'r2 [off]: when groupInArea -> openTribute, setSignal, switchOnRule',
      'r3 [off, repeat, pause 60s]: when seatDefeated -> sendGroup, switchOffRule',
      'r4 [on, visible, objective t1]: when ruleLastHeld -> winMatch',
      'r5 [on]: on switch -> setWeather, switchOnRule, sendGroup',
      'r6 [on, repeat 300s] "Fala": when seatDefeated -> spawnPeople, equipPeople, spawnBuilding, travelToMap',
      'r7 [off, skip]: when groupInArea -> setStance ×2',
    ]);
    expect(summaries(false)[0]).toMatch(/^r1 \[on\] "Odprawa": At start: /);
  });

  it('keeps the conditions of a rule without actions, and marks a hidden objective', () => {
    const model = agentModel(goldenScript(), { subMaps: false });
    const reading = ruleReading(agentPorts(), model, null);
    const waiting: Rule = {
      id: 'r8',
      objective: 't1',
      require: 'all',
      conditions: [{ kind: 'seatDefeated', seat: 2 }],
      actions: [],
    };
    expect(ruleSummary(waiting, reading)).toBe(
      'r8 [off, hidden, objective t1 "Witaj"]: When seatDefeated seat=2: nothing (it has no actions yet). Once.',
    );
    expect(ruleLabels({ ...waiting, conditions: [] }, reading)).toBe(
      'r8 [off, hidden, objective t1]: nothing',
    );
  });
});
