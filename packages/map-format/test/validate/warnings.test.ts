import { describe, expect, it } from 'vitest';
import { computerSeat } from '../computer-seat.js';
import {
  briefing,
  draft,
  meta,
  multiplayerMeta,
  PERSON,
  picture,
  rule,
  SEAT,
  script,
  scriptWithRules,
  subMap,
  terrain,
  textsDocument,
  warningsOf,
} from './fixture.js';

const warned = (fields: Record<string, unknown>) => warningsOf(draft({ script: script(fields) }));
const POINT = { id: 'p1', kind: 'point', hx: 1, hy: 1 };
const AREA = { id: 'a2', kind: 'area', hx: 1, hy: 1, range: 2 };

describe('map warnings', () => {
  it('warns of a repeating rule without a time condition or a press to wait for', () => {
    const waits = { kind: 'timePassed', seconds: 60 };
    const sometimes = { kind: 'randomTimePassed', seconds: 60 };
    const sees = { kind: 'seatDefeated', seat: 0 };
    // A press paces its rule: it holds in the judging of that press alone.
    const pressed = { kind: 'buttonPressed', button: 'bt1', seat: 0 };
    const rules = [
      rule('r1', [sees], [], { repeat: true }),
      rule('r2', [sees, waits], [], { repeat: true }),
      rule('r3', [sometimes], [], { repeat: true }),
      rule('r4', [sees], []),
      rule('r5', [pressed], [], { repeat: true }),
      rule('r6', [{ ...pressed, not: true }], [], { repeat: true }),
    ];
    const buttons = [{ id: 'bt1', text: 't1', icon: 'horn' }];
    expect(warningsOf(draft({ script: scriptWithRules(rules, { buttons }) }))).toEqual([
      'script.repeatWithoutTime @ script folders.0.rules.0',
      'script.repeatWithoutTime @ script folders.0.rules.5',
    ]);
  });

  it('warns of a rule for several seats whose runs do the same', () => {
    const fell = (seat: unknown) => ({ kind: 'seatDefeated', seat });
    const switches = (id: string) => ({ kind: 'switchOnRule', rule: id });
    const rules = [
      rule('r1', [fell(0)], [switches('r6')], { seats: [0, 1] }),
      rule('r2', [fell('thisSeat')], [switches('r6')], { seats: [0, 1] }),
      rule('r3', [fell(0)], [switches('r2')], { seats: [0, 1] }),
      rule('r4', [fell(0)], [switches('r6')], { seats: [0] }),
      rule('r5', [fell('thisSeat')], [switches('r7')], { seats: [0, 1] }),
      rule('r6', [fell(0)], []),
      rule('r7', [{ kind: 'timePassed', seconds: 60 }], [switches('r6')], { seats: [0, 1] }),
    ];
    const alike = warningsOf(draft({ script: scriptWithRules(rules) })).filter((row) =>
      row.startsWith('script.seatRunsAlike'),
    );
    expect(alike).toEqual(['script.seatRunsAlike @ script folders.0.rules.0.seats']);
  });

  it('warns of a random switch asking for more rules than it lists, which switches every one on', () => {
    const draws = (count: number) => ({ kind: 'switchOnRandomRules', rules: ['r2', 'r3'], count });
    const rules = [
      rule('r1', [{ kind: 'always' }], [draws(2), draws(3)]),
      rule('r2', [], []),
      rule('r3', [], []),
    ];
    expect(warningsOf(draft({ script: scriptWithRules(rules) }))).toEqual([
      'script.randomCountPastRules @ script folders.0.rules.0.actions.1.count',
    ]);
  });

  it('warns of victory rows on a map not listed for multiplayer, which the game does not read', () => {
    const victory = [{ kind: 'wonByRule' }];
    expect(warned({ victory })).toEqual(['script.victoryOffMultiplayer @ script victory']);
    const listed = draft({ script: script({ victory, lobby: { offers: [] } }), meta: multiplayerMeta() });
    expect(warningsOf(listed)).toEqual([]);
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
      computer: [{ ...computerSeat(5), conditions: [{ id: 'c5', kind: 'seatDiedOut', seat: 6 }] }],
    };
    expect(warned(fields)).toEqual([
      'script.unlistedSeat @ script relations.0.to',
      'script.unlistedSeat @ script units.1.seat',
      'script.unlistedSeat @ script folders.0.rules.0.conditions.0.seat',
      'script.unlistedSeat @ script computer.0.seat',
      'script.unlistedSeat @ script computer.0.conditions.0.seat',
    ]);
  });

  it("warns of a text, title or description the map's language lacks", () => {
    const texts = textsDocument({ t1: { pol: 'Wikingowie' }, t2: { eng: 'Franks' }, t3: {} });
    const listed = meta({
      title: { eng: 'Valley' },
      description: { pol: 'Dolina wśród gór' },
      subMaps: [{ id: 's1', title: { ger: 'Höhle' }, description: { eng: 'A dark cave' } }],
    });
    const cave = subMap('s1', { texts: textsDocument({ t7: { eng: 'Cave' } }, 's1') });
    expect(warningsOf(draft({ meta: listed, texts: texts, subMaps: { s1: cave } }))).toEqual([
      'meta.missingMainLanguage @ meta title',
      'meta.missingMainLanguage @ meta subMaps.0.title',
      'meta.missingMainLanguage @ meta subMaps.0.description',
      'texts.missingMainLanguage @ texts texts.t2',
      'texts.missingMainLanguage @ texts texts.t3',
      'texts.missingMainLanguage @ s1/texts texts.t7',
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
      transitions: { ...ground.transitions, names: ['meadow 1', 'moss 1'] },
    });
    expect(warningsOf(draft({ terrain: renamed }))).toEqual([
      'terrain.unknownMaterial @ terrain materials.names.0',
      'terrain.unknownTransition @ terrain transitions.names.1',
    ]);
  });

  it('still warns when a later stage refuses the map', () => {
    const unlisted = { kind: 'winMatch', seat: 4 };
    const unplayable = scriptWithRules([rule('r1', [], [unlisted])], {
      seats: [{ ...SEAT, control: 'computer' }],
    });
    expect(warningsOf(draft({ script: unplayable }))).toEqual([
      'script.unlistedSeat @ script folders.0.rules.0.actions.0.seat',
    ]);
  });
});
