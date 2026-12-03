import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { mapChecks } from '../../../src/check/catalogue/index.js';
import { createProblemChecker } from '../../../src/check/checker.js';
import { SUB_MAP } from '../../fixtures/map.js';
import { playersScript, seatRow } from '../../fixtures/players.js';
import { rulesScript } from '../../fixtures/rules.js';
import { checked, mapOf, UNKNOWN_LINKS } from '../../support/check-findings.js';

/** A rule on at the start, or off there with `active: false`, which the format leaves out. */
const rule = (id: string, { active = true, ...fields }: Record<string, unknown>) => ({
  id,
  ...(active === true ? { active: true } : {}),
  require: 'all',
  conditions: [],
  actions: [],
  ...fields,
});
const scriptWith = (rules: readonly Record<string, unknown>[], fields: Record<string, unknown> = {}) =>
  playersScript({
    seats: [seatRow(0, 'blue', { control: 'human' })],
    units: [{ id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, tribe: 'viking', job: 'carrier' }],
    folders: [{ id: 'f1', rules }],
    ...fields,
  });
const ruleRows = (rules: readonly Record<string, unknown>[], fields: Record<string, unknown> = {}) =>
  checked(mapOf(scriptWith(rules, fields))).filter((row) => row.check.startsWith('rules.'));
/** The rows of the traps alone, without whether anybody can win. */
const trapRows = (rules: readonly Record<string, unknown>[], fields: Record<string, unknown> = {}) =>
  ruleRows(rules, fields).filter((row) => row.check !== 'rules.noWayToWin');

describe('the rule traps', () => {
  it("names a trap and an unused place of a sub-map's script under the sub-map", () => {
    const model = mapOf(scriptWith([]));
    const header = {
      document: 'script',
      format: MAP_FORMAT_VERSION,
      map: model.meta.header.map,
      subMap: SUB_MAP,
    } as const;
    const place = { id: 'p1', kind: 'point', hx: 3, hy: 3 } as const;
    model.setDocument(
      SUB_MAP,
      'script',
      scriptWith([rule('r2', { require: 'any' })], { header, places: [place] }),
      ['rules'],
    );
    const rows = checked(model).filter((row) => row.subject.startsWith(`${SUB_MAP}/`));
    expect(rows.map((row) => [row.check, row.subject, row.to?.kind])).toEqual([
      ['rules.anyWithoutConditions', `${SUB_MAP}/r2`, 'rule'],
      ['rules.unusedPlace', `${SUB_MAP}/p1`, 'place'],
    ]);
  });

  it('names a rule off at the start that no other rule the game plays switches on', () => {
    const on = { kind: 'switchOnRule', rule: 'r2' };
    const rows = ruleRows([
      rule('r1', { actions: [on] }),
      rule('r2', { active: false }),
      rule('r3', { active: false, actions: [{ kind: 'switchOnRule', rule: 'r3' }] }),
      rule('r4', { active: false, skip: true }),
      rule('r5', { skip: true, actions: [{ kind: 'switchOnRule', rule: 'r6' }] }),
      rule('r6', { active: false }),
    ]).filter((row) => row.check === 'rules.neverSwitchedOn');
    expect(rows.map((row) => [row.subject, row.to])).toEqual([
      ['/r3', { kind: 'rule', rule: 'r3' }],
      ['/r6', { kind: 'rule', rule: 'r6' }],
    ]);
  });

  it('leaves out a rule without actions whose conditions another rule the game plays asks after', () => {
    const ask = (id: string) => ({ kind: 'ruleHolds', rule: id });
    const rows = ruleRows([
      rule('r1', { conditions: [ask('r2'), ask('r3')] }),
      rule('r2', { active: false, require: 'none' }),
      rule('r3', { active: false, actions: [{ kind: 'switchOnRule', rule: 'r1' }] }),
      rule('r4', { active: false }),
      rule('r5', { skip: true, conditions: [ask('r4')] }),
    ]).filter((row) => row.check === 'rules.neverSwitchedOn');
    // An action of an asked rule still never runs, and a skipped rule asks nothing.
    expect(rows.map((row) => row.subject)).toEqual(['/r3', '/r4']);
  });

  it('names a rule that waits for any of no conditions, and a pause that paces nothing', () => {
    const seen = { kind: 'seatDefeated', seat: 0 };
    const pause = { kind: 'timePassed', seconds: 60 };
    const rows = trapRows([
      rule('r1', { require: 'any' }),
      rule('r2', { require: 'none' }),
      rule('r3', { require: 'any', repeat: true, conditions: [seen, pause] }),
      rule('r4', { require: 'all', repeat: true, conditions: [seen, pause] }),
    ]);
    expect(rows.map((row) => [row.check, row.subject])).toEqual([
      ['rules.anyWithoutConditions', '/r1'],
      ['rules.pauseUnpaced', '/r3'],
    ]);
  });

  it('names a line on everyone without a group, and a wait for nobody alive in a group nothing fills', () => {
    const groups = [
      { id: 'g1', kind: 'people', number: 200 },
      { id: 'g2', kind: 'people', number: 201 },
      { id: 'g3', kind: 'people', number: 202 },
    ];
    const units = [
      { id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, tribe: 'viking', job: 'carrier', group: 'g1' },
    ];
    const rows = trapRows(
      [
        rule('r1', {
          conditions: [
            { kind: 'peopleGone', people: 'g1' },
            { kind: 'peopleGone', people: 'g2' },
            { kind: 'peopleGone', people: 'g3' },
          ],
          actions: [{ kind: 'removePeople', people: 'untagged' }],
        }),
        rule('r2', {
          actions: [
            {
              kind: 'spawnPeople',
              seat: 0,
              tribe: 'viking',
              job: 'carrier',
              point: 'p1',
              into: 'g3',
              behavior: [],
              count: 1,
            },
          ],
        }),
      ],
      { groups, units, places: [{ id: 'p1', kind: 'point', hx: 3, hy: 3 }] },
    ).filter((row) => row.check !== 'rules.unusedPlace');
    expect(rows.map((row) => [row.check, row.to])).toEqual([
      ['rules.emptyGroupDied', { kind: 'rule', rule: 'r1', line: { list: 'conditions', index: 1 } }],
      ['rules.untaggedGroup', { kind: 'rule', rule: 'r1', line: { list: 'actions', index: 0 } }],
    ]);
  });

  it('names places and groups nothing uses, a computer plan counting, and a group of placed units not', () => {
    const script = rulesScript();
    expect(checked(mapOf(script)).filter((row) => row.check.startsWith('rules.unused'))).toEqual([]);
    const empty = { id: 'g3', kind: 'people', number: 400 } as const;
    const spot = { id: 'p9', kind: 'point', hx: 50, hy: 52 } as const;
    const unused = mapOf({ ...script, groups: [...script.groups, empty], places: [...script.places, spot] });
    expect(checked(unused).filter((row) => row.check.startsWith('rules.unused'))).toEqual([
      {
        check: 'rules.unusedPlace',
        subject: '/p9',
        message: 'rules.unusedPlace',
        params: {},
        to: { kind: 'place', place: 'p9' },
      },
      {
        check: 'rules.unusedGroup',
        subject: '/g3',
        message: 'rules.unusedGroup',
        params: {},
        to: { kind: 'group', group: 'g3' },
      },
    ]);
  });
});

describe('a check run again', () => {
  it('drops an unused group once a placed unit joins it, an edit of the units alone', () => {
    const script = rulesScript();
    const model = mapOf({ ...script, groups: [...script.groups, { id: 'g3', kind: 'people', number: 400 }] });
    const checker = createProblemChecker(
      mapChecks(model, {
        isHeadquarters: () => false,
        links: UNKNOWN_LINKS,
        houseTribe: () => undefined,
        isMonster: () => false,
      }),
    );
    // As the editor does, each edit marks the checks that read the parts it changed.
    model.listen((change) => checker.markChanged(change.parts));
    const unused = () => checker.refresh(model).filter((finding) => finding.check === 'rules.unusedGroup');
    expect(unused()).toHaveLength(1);
    const { main } = model;
    const units = main.script.units.map((unit, at) => (at === 0 ? { ...unit, group: 'g3' as const } : unit));
    model.setDocument(null, 'script', { ...main.script, units }, ['units']);
    expect(unused()).toEqual([]);
  });
});

describe('the way to win', () => {
  const won = { kind: 'winMatch', seat: 0 };

  it('needs a rule the game plays that gives a win under the own rules of a scenario', () => {
    const noWin = (rules: readonly Record<string, unknown>[]) =>
      ruleRows(rules)
        .filter((row) => row.check === 'rules.noWayToWin')
        .map((row) => row.to);
    expect(noWin([])).toEqual([]);
    expect(noWin([rule('r1', { actions: [won] })])).toEqual([]);
    expect(noWin([rule('r1', { actions: [won], skip: true })])).toEqual([{ kind: 'ending' }]);
    expect(noWin([rule('r1', {})])).toEqual([{ kind: 'ending' }]);
  });

  it('leaves a map with a lobby table to the game, which adds the last one standing', () => {
    const lobby = { offers: [] };
    expect(ruleRows([rule('r1', {})], { lobby }).map((row) => row.check)).not.toContain('rules.noWayToWin');
  });

  it('says a choice waits for players while the map has too few', () => {
    const model = mapOf(scriptWith([]));
    model.setEditor({ ...model.editor, ending: { choice: 'eliminate' } }, ['rules']);
    expect(checked(model).map((row) => row.check)).toContain('rules.endingWaiting');
  });

  it('says the folder the ending was written into is gone, and leads to the ending', () => {
    const model = mapOf(rulesScript());
    const [folder] = model.main.script.folders;
    if (folder === undefined) throw new Error('the fixture holds a folder');
    model.setEditor({ ...model.editor, ending: { choice: 'ownRules', folder: folder.id } }, ['rules']);
    expect(checked(model, 'rules.endingFolderGone')).toEqual([]);
    model.setEditor({ ...model.editor, ending: { choice: 'ownRules', folder: 'f99' } }, ['rules']);
    expect(checked(model, 'rules.endingFolderGone')).toEqual([
      {
        check: 'rules.endingFolderGone',
        subject: '/map',
        message: 'rules.endingFolderGone',
        params: {},
        to: { kind: 'ending' },
      },
    ]);
  });
});

describe('the marks of the editor`s document', () => {
  it('finds a mark about something the map no longer has, one finding a mark', () => {
    const model = mapOf(rulesScript());
    const held = (target: object, subMap?: string) => ({
      check: 'rules.unusedPlace',
      ...(subMap ? { subMap } : {}),
      target,
    });
    const intended = [
      held({ kind: 'map' }),
      held({ kind: 'seat', seat: 3 }),
      held({ kind: 'id', id: 'r1' }),
      held({ kind: 'id', id: 'r999' }),
      held({ kind: 'cell', cell: 1_000_000 }),
      held({ kind: 'asset', asset: '0123456789abcdef' }),
      held({ kind: 'map' }, 's9'),
    ] as typeof model.editor.intended;
    model.setEditor({ ...model.editor, intended }, ['rules']);
    expect(checked(model, 'check.staleMark').map((row) => row.message)).toEqual([
      'check.staleMark',
      'check.staleMark',
      'check.staleMark',
      'check.staleMark',
    ]);
  });
});
