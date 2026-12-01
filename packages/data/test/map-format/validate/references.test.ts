import { describe, expect, it } from 'vitest';
import { computerSeat } from '../computer-seat.js';
import {
  briefing,
  draft,
  meta,
  PERSON,
  picture,
  recording,
  refusalsOf,
  rule,
  SEAT,
  script,
  scriptWithRules,
  strings,
  subMap,
  warningsOf,
} from './fixture.js';

const refused = (fields: Record<string, unknown>) => refusalsOf(draft({ script: script(fields) }));
type Line = Record<string, unknown>;
const refusedRule = (conditions: Line[], actions: Line[], fields: Record<string, unknown> = {}) =>
  refusalsOf(draft({ script: scriptWithRules([rule('r1', conditions, actions)], fields) }));
const group = (id: string, kind: string, number: number) => ({ id, kind, number });
const POINT = { id: 'p1', kind: 'point', hx: 1, hy: 1 };
const AREA = { id: 'a2', kind: 'area', hx: 1, hy: 1, range: 2 };
const HOUSE = { id: 'u2', kind: 'building', hx: 2, hy: 2, seat: 0, house: 'Viking HQ', level: 0 };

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

  it('refuses a computer seat with an unfilled condition, combined slot or place', () => {
    const computer = {
      ...computerSeat(0),
      defaultPosition: null,
      conditions: [
        { slot: 1, kind: 'onConditions', sticky: true, mode: 'any', slots: [7, null] },
        {
          slot: 2,
          kind: 'onCreatureInRange',
          sticky: true,
          area: null,
          player: 'any',
          enemiesOnly: true,
          soldiersOnly: true,
        },
      ],
      tasks: [
        {
          kind: 'attack',
          weight: 1,
          condition: null,
          area: null,
          min: 1,
          max: 2,
          rally: null,
          stance: 'attack',
        },
        {
          kind: 'createCreatures',
          weight: 1,
          condition: 'always',
          tribe: 'viking',
          job: 'soldier',
          point: null,
          count: 1,
          once: true,
        },
      ],
    };
    expect(refused({ computer: [computer] })).toEqual([
      'references.emptyField @ script computer.0.defaultPosition',
      'references.emptyField @ script computer.0.conditions.0.slots.1',
      'references.emptyField @ script computer.0.conditions.1.area',
      'references.emptyField @ script computer.0.tasks.0.condition',
      'references.emptyField @ script computer.0.tasks.0.area',
      'references.emptyField @ script computer.0.tasks.0.rally',
      'references.emptyField @ script computer.0.tasks.1.point',
    ]);
  });

  it('resolves every id a line names in its own script, strings and briefing', () => {
    const conditions = [
      { kind: 'pointRevealed', seat: 0, point: 'p9' },
      { kind: 'peopleInArea', people: 'g9', area: 'a9' },
      { kind: 'ruleHolds', rule: 'r9' },
      { kind: 'tributePaid', tribute: 'tr9' },
      { kind: 'peopleGone', people: 'untagged' },
    ];
    const actions = [
      { kind: 'setSignal', seat: 0, signal: 'sg9', raised: true },
      { kind: 'showInfoText', seat: 'every', infoLine: 0, text: 't9' },
      { kind: 'showPage', page: 'pg9', current: false },
      { kind: 'setWeather', square: 'sq9', weather: 'snow', density: 500 },
      { kind: 'travelToMap', map: 's9' },
      { kind: 'travelToMap', map: { campaign: 2, mission: 3 } },
      { kind: 'revealArea', seat: 0, area: 'wholeMap' },
    ];
    const path = (list: string, at: number, field: string) =>
      `script folders.0.rules.0.${list}.${at}.${field}`;
    expect(refusedRule(conditions, actions)).toEqual([
      `references.dangling @ ${path('conditions', 0, 'point')}`,
      `references.dangling @ ${path('conditions', 1, 'people')}`,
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

  it('takes a group only in a slot of its kind, except a buildings group read as animals, which warns', () => {
    const groups = [group('g1', 'people', 1), group('g2', 'buildings', 2), group('g3', 'animals', 3)];
    const conditions = [
      { kind: 'buildingsRevealed', seat: 0, buildings: 'g1' },
      { kind: 'buildingsRevealed', seat: 0, buildings: 'g3' },
      { kind: 'animalsRevealed', seat: 0, animals: 'g2' },
    ];
    expect(refusedRule(conditions, [], { groups })).toEqual([
      'references.wrongKind @ script folders.0.rules.0.conditions.0.buildings',
      'references.wrongKind @ script folders.0.rules.0.conditions.1.buildings',
    ]);
    const readAsAnimals = scriptWithRules([rule('r1', conditions.slice(2), [])], { groups });
    expect(refusalsOf(draft({ script: readAsAnimals }))).toEqual([]);
    expect(warningsOf(draft({ script: readAsAnimals }))).toEqual([
      'script.animalsReadBuildings @ script folders.0.rules.0.conditions.0.animals',
    ]);
  });

  it('puts a unit into a group of its kind, a person into buildings and a vehicle, a family of people', () => {
    const cart = { id: 'u3', kind: 'vehicle', hx: 2, hy: 1, seat: 0, tribe: 'viking', vehicle: 'handcart' };
    const units = [
      { ...PERSON, group: 'g2', home: 'u3', work: 'u9', crews: { vehicle: 'u2', inside: true } },
      { ...HOUSE, group: 'g9' },
      cart,
    ];
    const families = [
      { kind: 'marry', woman: 'u1', man: 'u2' },
      { kind: 'childOf', child: 'u9', woman: 'u1' },
    ];
    expect(refused({ units, families, groups: [group('g2', 'buildings', 2)] })).toEqual([
      'references.wrongKind @ script units.0.group',
      'references.wrongKind @ script units.0.home',
      'references.dangling @ script units.0.work',
      'references.wrongKind @ script units.0.crews.vehicle',
      'references.dangling @ script units.1.group',
      'references.wrongKind @ script families.0.man',
      'references.dangling @ script families.1.child',
    ]);
  });

  it("resolves a seat's, a group's, a rule's and a module's texts", () => {
    const gearSchedule = {
      seats: [0],
      steps: [{ atSeconds: 60, notice: { title: 't4' }, grants: [{ goods: ['wood'] }] }],
    };
    const fields = {
      seats: [{ ...SEAT, name: 't1', shortName: 't2' }],
      groups: [{ ...group('g1', 'people', 1), name: 't3' }],
      modules: { gearSchedule },
      folders: [{ id: 'f1', rules: [rule('r1', [], [], { goalText: 't5' })] }],
    };
    expect(refusalsOf(draft({ script: script(fields), strings: strings({ t1: {} }) }))).toEqual([
      'references.dangling @ script seats.0.shortName',
      'references.dangling @ script groups.0.name',
      'references.dangling @ script folders.0.rules.0.goalText',
      'references.dangling @ script modules.gearSchedule.steps.0.notice.title',
    ]);
  });

  it("resolves a computer seat's places and the signal it waits for", () => {
    expect(refused({ computer: [computerSeat(0)] })).toEqual([
      'references.dangling @ script computer.0.conditions.0.signal',
      'references.dangling @ script computer.0.tasks.0.area',
      'references.dangling @ script computer.0.tasks.0.rally',
    ]);
    const signals = [{ id: 'sg1', slot: 4 }];
    expect(refused({ computer: [computerSeat(0)], places: [POINT, AREA], signals })).toEqual([]);
  });

  it("resolves a sub-map's texts in its own strings, and assets in the map's", () => {
    const listed = meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] });
    const named = script({ seats: [{ ...SEAT, name: 't1' }] }, 's1');
    const subMaps = { s1: subMap('s1', { script: named }) };
    expect(
      refusalsOf(draft({ meta: listed, subMaps, strings: strings({ t1: { pol: 'Wikingowie' } }) })),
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
        { kind: 'view', shows: { kind: 'human', group: 'g99' } },
        { kind: 'view', shows: { kind: 'figure', group: 'g5' } },
      ],
    };
    const converted = {
      id: 'pg2',
      label: 'Koniec',
      converted: { pol: [{ kind: 'picture', file: `${'f'.repeat(16)}.png`, width: 4, height: 4 }] },
      voices: { pol: { 3: image.id } },
    };
    const listed = meta({ assets: [image.row, voice.row], picture: voice.id });
    // A view shows a person, so its group is a people group.
    const groups = script({ groups: [{ id: 'g5', kind: 'buildings', number: 5 }] });
    const map = draft({ meta: listed, assets, script: groups, briefing: briefing([page, converted]) });
    expect(refusalsOf(map)).toEqual([
      'references.wrongKind @ meta picture',
      'references.wrongKind @ briefing pages.0.layout.1.asset',
      'references.wrongKind @ briefing pages.0.layout.2.assets.pol',
      'references.dangling @ briefing pages.1.converted.pol.0.file',
      'references.wrongKind @ briefing pages.1.voices.pol.3',
      'references.dangling @ briefing pages.0.layout.0.text',
      'references.dangling @ briefing pages.0.layout.3.speaker',
      'references.dangling @ briefing pages.0.layout.3.text',
      'references.dangling @ briefing pages.0.layout.4.shows.group',
      'references.wrongKind @ briefing pages.0.layout.5.shows.group',
    ]);
  });

  it('takes a picture of either type, and the file of a converted page only of the type it names', () => {
    const image = picture(1);
    const pictureAt = (file: string) => ({
      id: 'pg1',
      label: 'Koniec',
      converted: { pol: [{ kind: 'picture', file, width: 4, height: 4 }] },
    });
    const webp = { ...image.row, type: 'image/webp' } as const;
    const asWebp = { [image.id]: { type: 'image/webp', bytes: image.file.bytes } as const };
    const refused = (file: string) =>
      refusalsOf(
        draft({
          meta: meta({ assets: [webp], picture: image.id }),
          assets: asWebp,
          briefing: briefing([pictureAt(file)]),
        }),
      ).filter((reason) => reason.startsWith('references.'));
    expect(refused(`${image.id}.webp`)).toEqual([]);
    expect(refused(`${image.id}.png`)).toEqual([
      'references.wrongKind @ briefing pages.0.converted.pol.0.file',
    ]);
  });
});
