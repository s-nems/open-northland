import { describe, expect, it } from 'vitest';
import type { MapFiles } from '../../../src/map-format/files.js';
import { validateMap } from '../../../src/map-format/validate/validate.js';
import { computerSeat } from '../computer-seat.js';
import {
  briefing,
  draft,
  filesOf,
  meta,
  NAMES,
  PERSON,
  picture,
  rule,
  SEAT,
  script,
  scriptWithRules,
  strings,
  subMap,
  terrain,
  warningsOf,
} from './fixture.js';

const warned = (fields: Record<string, unknown>) => warningsOf(draft({ script: script(fields) }));
const POINT = { id: 'p1', kind: 'point', hx: 1, hy: 1 };
const AREA = { id: 'a2', kind: 'area', hx: 1, hy: 1, range: 2 };

describe('map warnings', () => {
  it('warns of a line kept as written', () => {
    const raw = { op: 'raw', tokens: ['SetLandspace', '40', '60'] };
    expect(warningsOf(draft({ script: scriptWithRules([rule('r1', [], [raw])]) }))).toEqual([
      'script.rawLine @ script folders.0.rules.0.actions.0',
    ]);
  });

  it('warns of a repeating rule without a time condition', () => {
    const waits = { op: 'TimeGone', seconds: 60 };
    const sometimes = { op: 'RandomTimeGone', seconds: 60 };
    const sees = { op: 'PlayerDied', player: 0 };
    const rules = [
      rule('r1', [sees], [], { repeat: true }),
      rule('r2', [sees, waits], [], { repeat: true }),
      rule('r3', [sometimes], [], { repeat: true }),
      rule('r4', [sees], []),
    ];
    expect(warningsOf(draft({ script: scriptWithRules(rules) }))).toEqual([
      'script.repeatWithoutTime @ script folders.0.rules.0',
    ]);
  });

  it('warns of goal table rows on a map without a lobby table, which the game does not read', () => {
    const goals = [{ kind: 'wonByMission' }];
    const lobby = { offers: [], hidden: [], fixedColours: false, unparsed: [] };
    expect(warned({ goals })).toEqual(['script.goalsWithoutLobby @ script goals']);
    expect(warned({ goals, lobby })).toEqual([]);
  });

  it('warns once of each seat the roster does not list, wherever the script names it', () => {
    const rules = [
      rule('r1', [{ op: 'PlayerDied', player: 4 }], [{ op: 'InfoClear', player: 'every', line: 0 }]),
    ];
    const fields = {
      folders: [{ id: 'f1', rules }],
      relations: [{ from: 0, to: 2, stance: 'enemy' }],
      relationLocks: [{ kind: 'hide', a: 0, b: 2 }],
      units: [PERSON, { id: 'u2', kind: 'signpost', hx: 1, hy: 1, seat: 3 }],
      places: [POINT, AREA],
      computer: [{ ...computerSeat(5), conditions: [{ slot: 1, kind: 'onPlayerDead', player: 6 }] }],
    };
    expect(warned(fields)).toEqual([
      'script.unlistedSeat @ script relations.0.to',
      'script.unlistedSeat @ script units.1.seat',
      'script.unlistedSeat @ script folders.0.rules.0.conditions.0.player',
      'script.unlistedSeat @ script computer.0.seat',
      'script.unlistedSeat @ script computer.0.conditions.0.player',
    ]);
  });

  it('warns of script player 20 where the game reads no seat, and not where it owns wild animals', () => {
    const conditions = [
      { op: 'PlayerDied', player: 'wild' },
      { op: 'NumberOfAnimals', player: 'wild', tribe: 'bears', amount: 3 },
    ];
    expect(warningsOf(draft({ script: scriptWithRules([rule('r1', conditions, [])]) }))).toEqual([
      'script.wildSeatUnread @ script folders.0.rules.0.conditions.0.player',
    ]);
  });

  it("warns of a text, title or description the map's language lacks", () => {
    const texts = strings({ t1: { pol: 'Wikingowie' }, t2: { eng: 'Franks' }, t3: {} });
    const listed = meta({
      title: { eng: 'Valley' },
      description: { pol: 'Dolina wśród gór' },
      subMaps: [{ id: 's1', title: { ger: 'Höhle' }, description: { eng: 'A dark cave' } }],
    });
    const cave = subMap('s1', { strings: strings({ t7: { eng: 'Cave' } }, 's1') });
    expect(warningsOf(draft({ meta: listed, strings: texts, subMaps: { s1: cave } }))).toEqual([
      'meta.missingMainLanguage @ meta title',
      'meta.missingMainLanguage @ meta subMaps.0.title',
      'meta.missingMainLanguage @ meta subMaps.0.description',
      'strings.missingMainLanguage @ strings texts.t2',
      'strings.missingMainLanguage @ strings texts.t3',
      'strings.missingMainLanguage @ s1/strings texts.t7',
    ]);
  });

  it('warns of an asset no picture, page or recording names', () => {
    const shown = picture(1);
    const paged = picture(2);
    const spare = picture(3);
    const page = { id: 'pg1', label: 'Wstęp', layout: [{ kind: 'picture', asset: paged.id }] };
    const listed = meta({ assets: [shown.row, paged.row, spare.row], picture: shown.id });
    const assets = { [shown.id]: shown.file, [paged.id]: paged.file, [spare.id]: spare.file };
    expect(warningsOf(draft({ meta: listed, assets, briefing: briefing([page]) }))).toEqual([
      'meta.unreferencedAsset @ meta assets.2',
    ]);
  });

  it('warns of an ending folder the script lacks', () => {
    const ending = (folder: string) => meta({ ending: { choice: 'goods', folder } });
    expect(warningsOf(draft({ meta: ending('f1') }))).toEqual([]);
    expect(warningsOf(draft({ meta: ending('f2') }))).toEqual([
      'meta.danglingEndingFolder @ meta ending.folder',
    ]);
  });

  it('warns of an intended mark whose subject the map does not have', () => {
    const shown = picture(1);
    const check = 'rules.repeatWithoutPause';
    const subjects = [
      '/map',
      '/seat15',
      '/cell3',
      '/u1',
      '/f1',
      's1/u1',
      `/${shown.id}`,
      '/seat16',
      '/cell4',
      '/u2',
      's2/map',
      `s1/${shown.id}`,
      'u1',
      '/Map',
    ];
    const listed = meta({
      intended: subjects.map((subject) => ({ check, subject })),
      subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }],
      assets: [shown.row],
      picture: shown.id,
    });
    const marked = draft({ meta: listed, subMaps: { s1: subMap('s1') }, assets: { [shown.id]: shown.file } });
    expect(warningsOf(marked)).toEqual(
      [7, 8, 9, 10, 11, 12, 13].map((at) => `meta.staleIntendedMark @ meta intended.${at}`),
    );
  });

  it('leaves a mark on a sub-map alone in a room copy, which does not hold the sub-map', () => {
    const intended = [
      { check: 'rules.repeatWithoutPause', subject: 's1/r9' },
      { check: 'rules.repeatWithoutPause', subject: '/r9' },
    ];
    const listed = meta({ intended, subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] });
    const whole = filesOf(draft({ meta: listed, subMaps: { s1: subMap('s1') } }));
    const stale = (files: MapFiles) =>
      validateMap(files, NAMES).warnings.map((warned) => warned.path.join('.'));
    expect(stale(whole)).toEqual(['intended.0', 'intended.1']);
    expect(stale({ copy: 'room', documents: whole.documents, assets: null })).toEqual(['intended.1']);
  });

  it('warns of a material, pattern or transition name the pack lacks', () => {
    const ground = terrain();
    const renamed = terrain({
      materials: { ...ground.materials, names: ['moss'] },
      ground: { ...ground.ground, patterns: ['moss 01'] },
      transitions: { ...ground.transitions, records: ['meadow 1', 'moss 1'] },
    });
    expect(warningsOf(draft({ terrain: renamed }))).toEqual([
      'terrain.unknownMaterial @ terrain materials.names.0',
      'terrain.unknownPattern @ terrain ground.patterns.0',
      'terrain.unknownTransition @ terrain transitions.records.1',
    ]);
  });

  it('still warns when a later stage refuses the map', () => {
    const raw = { op: 'raw', tokens: ['SetLandspace'] };
    const unplayable = scriptWithRules([rule('r1', [], [raw])], { seats: [{ ...SEAT, type: 'computer' }] });
    expect(warningsOf(draft({ script: unplayable }))).toEqual([
      'script.rawLine @ script folders.0.rules.0.actions.0',
    ]);
  });
});
