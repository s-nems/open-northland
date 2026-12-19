import { describe, expect, it } from 'vitest';
import { computerSeat } from '../computer-seat.js';
import {
  briefing,
  draft,
  film,
  meta,
  PERSON,
  picture,
  recording,
  refusalsOf,
  rule,
  SEAT,
  script,
  scriptWithRules,
  subMap,
  subtitles,
  textsDocument,
  warningsOf,
} from './fixture.js';

const refused = (fields: Record<string, unknown>) => refusalsOf(draft({ script: script(fields) }));
type Line = Record<string, unknown>;
const refusedRule = (conditions: Line[], actions: Line[], fields: Record<string, unknown> = {}) =>
  refusalsOf(draft({ script: scriptWithRules([rule('r1', conditions, actions)], fields) }));
const group = (id: string, kind: string) => ({ id, kind });
const POINT = { id: 'p1', kind: 'point', hx: 1, hy: 1 };
const AREA = { id: 'a2', kind: 'area', hx: 1, hy: 1, range: 2 };
const HOUSE = {
  id: 'u2',
  kind: 'building',
  hx: 2,
  hy: 2,
  seat: 0,
  houseType: 'headquarters',
  set: 'viking',
  variant: 'ship',
};

describe('references stage', () => {
  it('refuses a typed line with a field the author has not filled', () => {
    expect(
      refusedRule(
        [{ kind: 'pointRevealed', seat: null, point: null }],
        [{ kind: 'switchOnRule', rule: 'r1' }],
      ),
    ).toEqual([
      'references.emptyField @ script folders.0.rules.0.conditions.0.seat',
      'references.emptyField @ script folders.0.rules.0.conditions.0.point',
    ]);
  });

  it('refuses a computer seat with an unfilled condition, combined condition, delay or place', () => {
    const computer = {
      ...computerSeat(0),
      idleArea: null,
      conditions: [
        { id: 'c1', kind: 'combined', require: 'any', conditions: ['c2', null] },
        { id: 'c2', kind: 'someoneInArea', area: null, seat: 'others' },
        { id: 'c3', kind: 'delayedChange', of: null, delaySeconds: 1 },
      ],
      tasks: [
        {
          kind: 'attack',
          weight: 1,
          condition: null,
          area: null,
          soldiers: { min: 1, max: 2 },
          rally: null,
          orders: 'attack',
        },
        {
          kind: 'spawnPeople',
          condition: 'always',
          figure: { profession: 'soldier' },
          point: null,
          into: 'none',
          count: 1,
          once: true,
        },
      ],
    };
    expect(refused({ computer: [computer] })).toEqual([
      'references.emptyField @ script computer.0.idleArea',
      'references.emptyField @ script computer.0.conditions.0.conditions.1',
      'references.emptyField @ script computer.0.conditions.1.area',
      'references.emptyField @ script computer.0.conditions.2.of',
      'references.emptyField @ script computer.0.tasks.0.condition',
      'references.emptyField @ script computer.0.tasks.0.area',
      'references.emptyField @ script computer.0.tasks.0.rally',
      'references.emptyField @ script computer.0.tasks.1.point',
    ]);
  });

  it('resolves every id a line names in its own script, texts and briefing', () => {
    const conditions = [
      { kind: 'pointRevealed', seat: 0, point: 'p9' },
      { kind: 'groupInArea', group: 'gp9', area: 'a9' },
      { kind: 'ruleHolds', rule: 'r9' },
      { kind: 'tributePaid', tribute: 'tr9' },
    ];
    const actions = [
      { kind: 'setSignal', seat: 0, signal: 'sg9', raised: true },
      { kind: 'showInfoText', seat: 'every', infoLine: 0, text: 't9' },
      { kind: 'showPage', page: 'pg9', current: false },
      { kind: 'setWeather', square: 'sq9', weather: 'snow', density: 500 },
      { kind: 'travelToMap', map: 's9' },
      { kind: 'travelToMap', map: { campaign: 2, mission: 3 } },
      { kind: 'revealArea', seat: 0, area: 'wholeMap' },
      { kind: 'removeGroup', group: 'untaggedPeople' },
    ];
    const path = (list: string, at: number, field: string) =>
      `script folders.0.rules.0.${list}.${at}.${field}`;
    expect(refusedRule(conditions, actions)).toEqual([
      `references.dangling @ ${path('conditions', 0, 'point')}`,
      `references.dangling @ ${path('conditions', 1, 'group')}`,
      `references.dangling @ ${path('conditions', 1, 'area')}`,
      `references.dangling @ ${path('conditions', 2, 'rule')}`,
      `references.dangling @ ${path('conditions', 3, 'tribute')}`,
      `references.dangling @ ${path('actions', 0, 'signal')}`,
      `references.dangling @ ${path('actions', 1, 'text')}`,
      `references.dangling @ ${path('actions', 2, 'page')}`,
      `references.dangling @ ${path('actions', 3, 'square')}`,
      `references.dangling @ ${path('actions', 4, 'map')}`,
    ]);
  });

  it('resolves the button a line names and the texts a button shows', () => {
    const buttons = [{ id: 'bt1', text: 't9', hint: 't8', icon: 'horn' }];
    const pressed = (button: string) => [{ kind: 'buttonPressed', button, seat: 0 }];
    const shown = (button: string) => [{ kind: 'showButton', button, seat: 'every' }];
    expect(refusedRule(pressed('bt1'), shown('bt2'), { buttons })).toEqual([
      'references.dangling @ script folders.0.rules.0.actions.0.button',
      'references.dangling @ script buttons.0.text',
      'references.dangling @ script buttons.0.hint',
    ]);
  });

  it('takes in a field of several kinds of group only a group of one of them, or its untagged', () => {
    const groups = [group('gp1', 'people'), group('gb2', 'buildings'), group('ga3', 'animals')];
    const conditions = [
      { kind: 'groupInArea', group: 'gp1', area: 'a2' },
      { kind: 'groupInArea', group: 'gb2', area: 'a2' },
      { kind: 'groupNear', group: 'gp1', otherGroup: 'ga3', range: 2 },
      { kind: 'groupInArea', group: 'untaggedVehicles', area: 'a2' },
      { kind: 'groupInArea', group: 'untaggedAnimals', area: 'a2' },
    ];
    const actions = [
      { kind: 'addGoodsToGroup', group: 'gb2', good: 'axe', amount: 1 },
      { kind: 'addGoodsToGroup', group: 'gp1', good: 'axe', amount: 1 },
      { kind: 'transferGroup', group: 'ga3', to: 0 },
      { kind: 'regroupVehicles', vehicles: 'untaggedPeople', into: 'none' },
      { kind: 'damageBuildingsInArea', seat: 0, area: 'a2', amount: 1, except: 'untaggedBuildings' },
      { kind: 'damageBuildingsInArea', seat: 0, area: 'a2', amount: 1, except: 'untaggedAnimals' },
    ];
    const at = (list: string, index: number, field: string) =>
      `script folders.0.rules.0.${list}.${index}.${field}`;
    expect(refusedRule(conditions, actions, { groups, places: [AREA] })).toEqual([
      `references.wrongKind @ ${at('conditions', 1, 'group')}`,
      `references.wrongKind @ ${at('conditions', 2, 'otherGroup')}`,
      `references.wrongKind @ ${at('conditions', 4, 'group')}`,
      `references.wrongKind @ ${at('actions', 1, 'group')}`,
      `references.wrongKind @ ${at('actions', 2, 'group')}`,
      `references.wrongKind @ ${at('actions', 3, 'vehicles')}`,
      `references.wrongKind @ ${at('actions', 5, 'except')}`,
    ]);
    const animals = scriptWithRules([rule('r1', [{ kind: 'groupGone', group: 'ga3' }], [])], { groups });
    expect(refusalsOf(draft({ script: animals }))).toEqual([]);
    expect(warningsOf(draft({ script: animals }))).toEqual([]);
  });

  it('puts a unit into a group of its kind, a person into buildings and a vehicle, a family of people', () => {
    const cart = {
      id: 'u3',
      kind: 'vehicle',
      hx: 2,
      hy: 1,
      seat: 0,
      vehicleType: 'handcart',
    };
    const units = [
      { ...PERSON, group: 'gb2', home: 'u3', work: 'u9', crews: { vehicle: 'u2', inside: true } },
      { ...HOUSE, group: 'gb9' },
      cart,
    ];
    const families = [
      { kind: 'couple', woman: 'u1', man: 'u2' },
      { kind: 'child', child: 'u9', mother: 'u3' },
    ];
    expect(refused({ units, families, groups: [group('gb2', 'buildings')] })).toEqual([
      'references.wrongKind @ script units.0.group',
      'references.wrongKind @ script units.0.home',
      'references.dangling @ script units.0.work',
      'references.wrongKind @ script units.0.crews.vehicle',
      'references.dangling @ script units.1.group',
      'references.wrongKind @ script families.0.man',
      'references.dangling @ script families.1.child',
      'references.wrongKind @ script families.1.mother',
    ]);
  });

  it("resolves a seat's, a group's and a rule's texts", () => {
    const fields = {
      seats: [{ ...SEAT, name: 't1', shortName: 't2' }],
      groups: [{ ...group('gp1', 'people'), name: 't3' }],
      folders: [{ id: 'f1', rules: [rule('r1', [], [], { objective: 't5' })] }],
    };
    expect(refusalsOf(draft({ script: script(fields), texts: textsDocument({ t1: {} }) }))).toEqual([
      'references.dangling @ script seats.0.shortName',
      'references.dangling @ script groups.0.name',
      'references.dangling @ script folders.0.rules.0.objective',
    ]);
  });

  it("resolves a computer seat's places and the signal it waits for", () => {
    expect(refused({ computer: [computerSeat(0)] })).toEqual([
      'references.dangling @ script computer.0.conditions.0.signal',
      'references.dangling @ script computer.0.tasks.0.area',
      'references.dangling @ script computer.0.tasks.0.rally',
    ]);
    const signals = [{ id: 'sg3' }, { id: 'sg4' }];
    expect(refused({ computer: [computerSeat(0)], places: [POINT, AREA], signals })).toEqual([]);
  });

  it("resolves the counter and the rule a computer seat's plan names, refusing them unfilled", () => {
    const plan = (counter: string | null, rule: string | null) => ({
      seat: 0,
      conditions: [{ id: 'c1', kind: 'counterIs', counter, comparison: 'equal', value: 2 }],
      tasks: [{ kind: 'switchOnRule', condition: 'c1', rule }],
    });
    const counters = [{ id: 'ct1', start: 0 }];
    const rules = (computer: unknown) =>
      refusalsOf(
        draft({ script: scriptWithRules([rule('r1', [], [])], { computer: [computer], counters }) }),
      );
    expect(rules(plan('ct1', 'r1'))).toEqual([]);
    expect(rules(plan('ct2', 'r2'))).toEqual([
      'references.dangling @ script computer.0.conditions.0.counter',
      'references.dangling @ script computer.0.tasks.0.rule',
    ]);
    expect(rules(plan(null, null))).toEqual([
      'references.emptyField @ script computer.0.conditions.0.counter',
      'references.emptyField @ script computer.0.tasks.0.rule',
    ]);
  });

  it("names only the seat's own conditions and the signals it waits for", () => {
    const seat = computerSeat(0);
    const conditions = [
      ...seat.conditions,
      { id: 'c1', kind: 'combined', require: 'any', conditions: ['c9', 'sg3', 'c5'] },
      { id: 'c2', kind: 'delayedChange', of: 'c8', delaySeconds: 1 },
    ];
    const signals = [{ id: 'sg3' }, { id: 'sg4' }];
    const other = { ...seat, seat: 1, conditions: [{ id: 'c9', kind: 'always' }], tasks: [] };
    expect(refused({ computer: [{ ...seat, conditions }, other], places: [POINT, AREA], signals })).toEqual([
      'references.dangling @ script computer.0.conditions.2.conditions.0',
      'references.dangling @ script computer.0.conditions.2.conditions.1',
      'references.dangling @ script computer.0.conditions.3.of',
    ]);
  });

  it("resolves a sub-map's texts in its own texts document, and assets in the map's", () => {
    const listed = meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] });
    const named = script({ seats: [{ ...SEAT, name: 't1' }] }, 's1');
    const subMaps = { s1: subMap('s1', { script: named }) };
    expect(
      refusalsOf(draft({ meta: listed, subMaps, texts: textsDocument({ t1: { pol: 'Wikingowie' } }) })),
    ).toEqual(['references.dangling @ s1/script seats.0.name']);
  });

  describe('sub-map starts', () => {
    const IDS = ['s1', 's2', 's3'] as const;
    const listing = meta({ subMaps: IDS.map((id) => ({ id, title: { pol: id } })) });
    const startsOf = (...targets: string[]) => [
      rule(
        'r1',
        [],
        targets.map((map) => ({ kind: 'travelToMap', map })),
      ),
    ];
    /** The map whose main script starts `s1` and whose sub-maps start the targets `starts` names. */
    const refusedStarts = (starts: Partial<Record<(typeof IDS)[number], readonly string[]>>) => {
      const subMaps = Object.fromEntries(
        IDS.map((id) => [
          id,
          subMap(id, {
            script: script({ folders: [{ id: 'f1', rules: startsOf(...(starts[id] ?? [])) }] }, id),
          }),
        ]),
      );
      return refusalsOf(draft({ meta: listing, script: scriptWithRules(startsOf('s1')), subMaps }));
    };
    const at = (subMapId: string, line: number) => `${subMapId}/script folders.0.rules.0.actions.${line}.map`;

    it('lets a sub-map start another that leads on and never back', () => {
      expect(refusedStarts({ s1: ['s2', 's3'], s2: ['s3'] })).toEqual([]);
    });

    it('refuses a sub-map that names nothing, starts itself or starts a loop back to itself', () => {
      expect(refusedStarts({ s1: ['s7'] })).toEqual([`references.dangling @ ${at('s1', 0)}`]);
      expect(refusedStarts({ s2: ['s3', 's2'] })).toEqual([`references.subMapStartsItself @ ${at('s2', 1)}`]);
      expect(refusedStarts({ s1: ['s2'], s2: ['s3'], s3: ['s1'] })).toEqual([
        `references.subMapCycle @ ${at('s1', 0)}`,
        `references.subMapCycle @ ${at('s2', 0)}`,
        `references.subMapCycle @ ${at('s3', 0)}`,
      ]);
    });
  });

  it('takes a picture where a page shows one, a recording where it plays one and a group a view shows', () => {
    const image = picture(1);
    const voice = recording(2);
    const assets = { [image.id]: image.file, [voice.id]: voice.file };
    const page = {
      id: 'pg1',
      label: 'Wstęp',
      layout: [
        { kind: 'title', text: 't1' },
        { kind: 'picture', asset: voice.id },
        { kind: 'voice', assets: { pol: image.id, eng: voice.id } },
        { kind: 'speech', speaker: 't2', text: 't1' },
        { kind: 'view', shows: { kind: 'person', group: 'gp99' } },
        { kind: 'view', shows: { kind: 'portrait', group: 'gb5' } },
      ],
    };
    const converted = {
      id: 'pg2',
      label: 'Koniec',
      converted: {
        pol: [
          { kind: 'picture', asset: 'f'.repeat(16) },
          { kind: 'voice', asset: image.id },
          { kind: 'lookAtGroup', group: 'gb5' },
          { kind: 'lookAtGroup', group: 'ga6' },
          { kind: 'lookAtGroup', group: 'gv98' },
          {
            kind: 'views',
            views: [
              { kind: 'node', hx: 1, hy: 1 },
              { kind: 'person', group: 'gb5' },
            ],
          },
        ],
      },
    };
    const listed = meta({ assets: [image.row, voice.row], picture: voice.id });
    // A view shows a person, so its group is a people group; a move goes to people, vehicles or buildings.
    const groups = script({
      groups: [
        { id: 'gb5', kind: 'buildings' },
        { id: 'ga6', kind: 'animals' },
      ],
    });
    const map = draft({ meta: listed, assets, script: groups, briefing: briefing([page, converted]) });
    expect(refusalsOf(map)).toEqual([
      'references.wrongKind @ meta picture',
      'references.wrongKind @ briefing pages.0.layout.1.asset',
      'references.wrongKind @ briefing pages.0.layout.2.assets.pol',
      'references.dangling @ briefing pages.1.converted.pol.0.asset',
      'references.wrongKind @ briefing pages.1.converted.pol.1.asset',
      'references.dangling @ briefing pages.0.layout.0.text',
      'references.dangling @ briefing pages.0.layout.3.speaker',
      'references.dangling @ briefing pages.0.layout.3.text',
      'references.dangling @ briefing pages.0.layout.4.shows.group',
      'references.wrongKind @ briefing pages.0.layout.5.shows.group',
      'references.wrongKind @ briefing pages.1.converted.pol.3.group',
      'references.dangling @ briefing pages.1.converted.pol.4.group',
      'references.wrongKind @ briefing pages.1.converted.pol.5.views.1.group',
    ]);
  });
});

describe('places that move', () => {
  const places = [
    { id: 'p1', kind: 'point', hx: 1, hy: 1, follows: 'gp1' },
    { id: 'p2', kind: 'point', hx: 1, hy: 1 },
    { id: 'p3', kind: 'point', hx: 1, hy: 1, follows: 'gp9' },
    { id: 'a1', kind: 'area', hx: 1, hy: 1, range: 1 },
  ];
  const groups = [{ id: 'gp1', kind: 'people' }];
  const moves = (place: string) => ({ kind: 'movePlace', place, group: 'gp1' });

  it('follow a group the script has, are moved only while they follow none, and never in a plan', () => {
    const landing = {
      kind: 'landing',
      condition: 'always',
      weight: 1,
      soldiers: { min: 1, max: 2 },
      area: 'a1',
      rally: 'p1',
      landAt: 'p2',
      orders: 'none',
    };
    const lines = refusalsOf(
      draft({
        script: scriptWithRules([rule('r1', [], [moves('p1'), moves('p2')])], {
          places,
          groups,
          computer: [{ seat: 0, conditions: [], tasks: [landing] }],
        }),
      }),
    );
    expect(lines).toEqual([
      'references.dangling @ script places.2.follows',
      'references.placeMoves @ script folders.0.rules.0.actions.0.place',
      'references.placeMoves @ script computer.0.tasks.0.rally',
      'references.placeMoves @ script computer.0.tasks.0.landAt',
    ]);
  });
});

describe('the references of films', () => {
  it('takes a picture as a film`s poster, subtitles in its languages, and a film where a page or a line plays one', () => {
    const image = picture(1);
    const voice = recording(2);
    const english = subtitles(3);
    const played = film(4, voice.id, { eng: english.id, pol: image.id, ger: 'f'.repeat(16) });
    const files = [image, voice, english, played];
    const assets = Object.fromEntries(files.map((each) => [each.id, each.file]));
    const page = {
      id: 'pg1',
      label: 'Wstęp',
      layout: [
        { kind: 'film', asset: image.id },
        { kind: 'film', asset: played.id },
      ],
    };
    const actions = [
      { kind: 'playVideo', seat: 0, film: played.id },
      { kind: 'playVideo', seat: 'every', film: voice.id },
      { kind: 'playVideo', seat: 'every', film: 'e'.repeat(16) },
    ];
    const map = draft({
      meta: meta({ assets: files.map((each) => each.row) }),
      assets,
      briefing: briefing([page]),
      script: scriptWithRules([rule('r1', [], actions)]),
    });
    const line = (at: number) => `script folders.0.rules.0.actions.${at}.film`;
    expect(refusalsOf(map)).toEqual([
      'references.wrongKind @ meta assets.3.poster',
      'references.wrongKind @ meta assets.3.subtitles.pol',
      'references.dangling @ meta assets.3.subtitles.ger',
      'references.wrongKind @ briefing pages.0.layout.0.asset',
      `references.wrongKind @ ${line(1)}`,
      `references.dangling @ ${line(2)}`,
    ]);
  });

  it('counts a film`s poster and subtitles as named, and warns of a film nothing plays', () => {
    const poster = picture(1);
    const english = subtitles(2);
    const spare = film(3, poster.id, { eng: english.id });
    const files = [poster, english, spare];
    const assets = Object.fromEntries(files.map((each) => [each.id, each.file]));
    const map = draft({ meta: meta({ assets: files.map((each) => each.row) }), assets });
    expect(warningsOf(map)).toEqual(['meta.unreferencedAsset @ meta assets.2']);
  });
});

describe('the references of counters and lists of rules', () => {
  const counters = [{ id: 'ct1', start: 0 }];

  it('refuses a counter, a listed rule or a counter of a goal text that names nothing', () => {
    const lines = refusalsOf(
      draft({
        script: scriptWithRules(
          [
            {
              ...rule(
                'r1',
                [{ kind: 'counterIs', counter: 'ct2', comparison: 'atLeast', value: 1 }],
                [
                  { kind: 'switchOnRandomRules', rules: ['r1', 'r9'], count: 1 },
                  { kind: 'addToCounter', counter: 'ct1', amount: -1 },
                ],
              ),
              objectiveCounter: 'ct3',
            },
          ],
          { counters },
        ),
      }),
    );
    expect(lines).toEqual([
      'references.dangling @ script folders.0.rules.0.conditions.0.counter',
      'references.dangling @ script folders.0.rules.0.actions.0.rules.1',
      'references.dangling @ script folders.0.rules.0.objectiveCounter',
    ]);
  });

  it('refuses what a number read from the map names and the map lacks, and one left unfilled', () => {
    const line = (value: object) => ({ kind: 'setCounter', counter: 'ct1', value });
    const lines = refusalsOf(
      draft({
        script: scriptWithRules(
          [
            rule(
              'r1',
              [],
              [
                line({ kind: 'counter', counter: 'ct2' }),
                line({ kind: 'people', seat: 0, area: 'a9' }),
                line({ kind: 'group', group: null }),
              ],
            ),
          ],
          { counters },
        ),
      }),
    );
    expect(lines).toEqual([
      'references.dangling @ script folders.0.rules.0.actions.0.value.counter',
      'references.dangling @ script folders.0.rules.0.actions.1.value.area',
      'references.emptyField @ script folders.0.rules.0.actions.2.value.group',
    ]);
  });

  it("finds the counters the main script shares from every script, and a script's own from it alone", () => {
    const adding = (counter: string) => [rule('r1', [], [{ kind: 'addToCounter', counter, amount: 1 }])];
    const refused = (counter: string) =>
      refusalsOf(
        draft({
          meta: meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] }),
          script: scriptWithRules(adding(counter), { counters, sharedCounters: [{ id: 'sc1', start: 0 }] }),
          subMaps: { s1: subMap('s1', { script: scriptWithRules(adding(counter), {}, 's1') }) },
        }),
      );
    const path = 'folders.0.rules.0.actions.0.counter';
    expect(refused('sc1')).toEqual([]);
    expect(refused('ct1')).toEqual([`references.dangling @ s1/script ${path}`]);
    expect(refused('sc2')).toEqual([
      `references.dangling @ script ${path}`,
      `references.dangling @ s1/script ${path}`,
    ]);
  });
  it('names the seat of a rule, and what each seat has one of, only where a seat is given', () => {
    const seats = [SEAT, { ...SEAT, seat: 1, control: 'computer', color: 'red' }];
    const killed = { kind: 'casualtyCount', seat: 'thisSeat', count: 3, tally: 'peopleKilled' };
    const paid = { kind: 'addGoodsToGroup', group: 'gb1', good: 'wood', amount: 1 };
    const things = {
      seats,
      groups: [{ id: 'gb1', kind: 'buildings', perSeat: true }],
      counters: [{ id: 'ct1', start: 0, perSeat: true }],
    };
    const forEach = { seats: [0, 1], objective: 't1', objectiveSeat: 'thisSeat', objectiveCounter: 'ct1' };
    const texts = { texts: textsDocument({ t1: { pol: 'Cel' } }) };
    expect(
      refusalsOf(
        draft({ ...texts, script: scriptWithRules([rule('r1', [killed], [paid], forEach)], things) }),
      ),
    ).toEqual([]);
    const { seats: _seats, ...once } = forEach;
    expect(
      refusalsOf(draft({ ...texts, script: scriptWithRules([rule('r1', [killed], [paid], once)], things) })),
    ).toEqual([
      'references.thisSeatOutside @ script folders.0.rules.0.objectiveSeat',
      'references.thisSeatOutside @ script folders.0.rules.0.conditions.0.seat',
      'references.perSeatOutside @ script folders.0.rules.0.objectiveCounter',
      'references.perSeatOutside @ script folders.0.rules.0.actions.0.group',
    ]);
    // A unit joins its own seat's group, a place that is one place follows no seat's, a page shows none.
    const wild = { id: 'u3', kind: 'animal', hx: 1, hy: 1, seat: 'wild', species: 'bears', group: 'ga2' };
    const page = {
      id: 'pg1',
      label: 'Wstęp',
      layout: [{ kind: 'view', shows: { kind: 'person', group: 'gp3' } }],
    };
    expect(
      refusalsOf(
        draft({
          briefing: briefing([page]),
          script: script({
            seats,
            groups: [
              { id: 'gb1', kind: 'buildings', perSeat: true },
              { id: 'ga2', kind: 'animals', perSeat: true },
              { id: 'gp3', kind: 'people', perSeat: true },
            ],
            places: [
              { ...POINT, follows: 'gp3' },
              { ...AREA, follows: 'gp3', perSeat: true },
            ],
            units: [PERSON, { ...HOUSE, group: 'gb1' }, wild],
          }),
        }),
      ),
    ).toEqual([
      'references.perSeatOutside @ script places.0.follows',
      'references.perSeatOutside @ script units.2.group',
      'references.perSeatOutside @ briefing pages.0.layout.0.shows.group',
    ]);
  });

  it('lets a figure of the seat of a rule name a people, which is the own of one seat alone', () => {
    const seats = [SEAT, { ...SEAT, seat: 1, control: 'computer', tribe: 'saracen', color: 'red' }];
    const allow = (seat: unknown) => ({
      kind: 'allowProfession',
      seat,
      figure: { tribe: 'viking', profession: 'carrier' },
    });
    const refusedFor = (seat: unknown, fields: Record<string, unknown>) =>
      refusalsOf(draft({ script: scriptWithRules([rule('r1', [], [allow(seat)], fields)], { seats }) }));
    expect(refusedFor('thisSeat', { seats: [0, 1] })).toEqual([]);
    expect(refusedFor(0, {})).toEqual([
      'references.ownTribeNamed @ script folders.0.rules.0.actions.0.figure.tribe',
    ]);
  });

  it('reads a rule for each seat as one rule only where it runs for every seat of the reader', () => {
    const seats = [
      SEAT,
      ...[1, 2].map((seat) => ({ ...SEAT, seat, control: 'computer', color: ['red', 'green'][seat - 1] })),
    ];
    const own = rule('r1', [], [], { seats: [0, 1] });
    const reads = (fields: Record<string, unknown>) =>
      rule('r2', [{ kind: 'ruleActive', rule: 'r1' }], [{ kind: 'switchOnRule', rule: 'r1' }], fields);
    const refused = (reader: Record<string, unknown>, fields: Record<string, unknown> = {}) =>
      refusalsOf(draft({ script: scriptWithRules([own, reads(reader)], { seats, ...fields }) }));
    expect(refused({ seats: [1] })).toEqual([]);
    const ambiguous = ['references.seatRuleAmbiguous @ script folders.0.rules.1.conditions.0.rule'];
    expect(refused({ seats: [1, 2] })).toEqual(ambiguous);
    expect(refused({})).toEqual(ambiguous);
    // A plan switches on the rule of its own seat.
    const plan = (seat: number) => ({
      ...computerSeat(seat),
      conditions: [],
      tasks: [{ kind: 'switchOnRule', condition: 'always', rule: 'r1' }],
    });
    expect(refused({ seats: [0] }, { computer: [plan(1)] })).toEqual([]);
    expect(refused({ seats: [0] }, { computer: [plan(2)] })).toEqual([
      'references.seatRuleAmbiguous @ script computer.0.tasks.0.rule',
    ]);
  });
});
