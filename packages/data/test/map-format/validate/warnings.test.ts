import { describe, expect, it } from 'vitest';
import { computerSeat } from '../computer-seat.js';
import {
  briefing,
  draft,
  meta,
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
  it('warns of a repeating rule without a time condition', () => {
    const waits = { kind: 'timePassed', seconds: 60 };
    const sometimes = { kind: 'randomTimePassed', seconds: 60 };
    const sees = { kind: 'seatDefeated', seat: 0 };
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

  it('warns of victory rows on a map without a lobby table, which the game does not read', () => {
    const victory = [{ kind: 'wonByRule' }];
    expect(warned({ victory })).toEqual(['script.victoryWithoutLobby @ script victory']);
    expect(warned({ victory, lobby: { offers: [] } })).toEqual([]);
  });

  it('warns once of each seat the roster does not list, wherever the script names it', () => {
    const rules = [
      rule(
        'r1',
        [{ kind: 'seatDefeated', seat: 4 }],
        [{ kind: 'clearInfoLine', seat: 'every', infoLine: 0 }],
      ),
    ];
    const fields = {
      folders: [{ id: 'f1', rules }],
      relations: [{ from: 0, to: 2, stance: 'enemy' }],
      relationFlags: [{ kind: 'hidden', a: 0, b: 2 }],
      units: [PERSON, { id: 'u2', kind: 'signpost', hx: 1, hy: 1, seat: 3 }],
      places: [POINT, AREA],
      computer: [{ ...computerSeat(5), conditions: [{ slot: 1, kind: 'seatDefeated', seat: 6 }] }],
    };
    expect(warned(fields)).toEqual([
      'script.unlistedSeat @ script relations.0.to',
      'script.unlistedSeat @ script units.1.seat',
      'script.unlistedSeat @ script folders.0.rules.0.conditions.0.seat',
      'script.unlistedSeat @ script computer.0.seat',
      'script.unlistedSeat @ script computer.0.conditions.0.seat',
    ]);
  });

  it('warns of script player 20 where the game reads no seat, and not where it owns wild animals', () => {
    const conditions = [
      { kind: 'seatDefeated', seat: 'wild' },
      { kind: 'animalCount', seat: 'wild', species: 'bears', count: 3 },
    ];
    expect(warningsOf(draft({ script: scriptWithRules([rule('r1', conditions, [])]) }))).toEqual([
      'script.wildSeatUnread @ script folders.0.rules.0.conditions.0.seat',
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

  it('warns of a material or transition name the pack lacks', () => {
    const ground = terrain();
    const renamed = terrain({
      materials: { ...ground.materials, names: ['moss'] },
      transitions: { ...ground.transitions, records: ['meadow 1', 'moss 1'] },
    });
    expect(warningsOf(draft({ terrain: renamed }))).toEqual([
      'terrain.unknownMaterial @ terrain materials.names.0',
      'terrain.unknownTransition @ terrain transitions.records.1',
    ]);
  });

  it('still warns when a later stage refuses the map', () => {
    const unread = { kind: 'winMatch', seat: 'wild' };
    const unplayable = scriptWithRules([rule('r1', [], [unread])], {
      seats: [{ ...SEAT, control: 'computer' }],
    });
    expect(warningsOf(draft({ script: unplayable }))).toEqual([
      'script.wildSeatUnread @ script folders.0.rules.0.actions.0.seat',
    ]);
  });
});
