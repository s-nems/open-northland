import { type ListingType, MAP_FORMAT_VERSION, type Place, ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { mapChecks } from '../../../src/check/catalogue/index.js';
import { createProblemChecker } from '../../../src/check/checker.js';
import { setEnding } from '../../../src/rules/script/ending.js';
import { SUB_MAP } from '../../fixtures/map.js';
import { playersScript, seatRow } from '../../fixtures/players.js';
import { endingNames, openWithScript, rulesScript } from '../../fixtures/rules.js';
import { checked, findingsOf, mapOf, UNKNOWN_LINKS } from '../../support/check-findings.js';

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
    units: [{ id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, profession: 'carrier' }],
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

  it('leaves out a divider between rules, which is off by design', () => {
    const never = { kind: 'never' };
    const rows = ruleRows([
      rule('r1', { active: false, label: '---- Wave 2 ----', conditions: [never] }),
      rule('r2', { active: false, label: '----------' }),
      rule('r3', { active: false, label: 'Wave 2', conditions: [never] }),
    ]).filter((row) => row.check === 'rules.neverSwitchedOn');
    expect(rows.map((row) => row.subject)).toEqual(['/r3']);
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

  it('leaves out a rule whose actions another rule the game plays runs, and names a run that loops back', () => {
    const run = (id: string) => ({ kind: 'runRuleActions', rule: id });
    const rows = ruleRows([
      rule('r1', { actions: [run('r2'), run('r3')] }),
      rule('r2', { active: false, actions: [{ kind: 'loseMatch', seat: 0 }] }),
      rule('r3', { active: false, actions: [run('r4')] }),
      rule('r4', { active: false, actions: [run('r3')] }),
      rule('r5', { skip: true, actions: [run('r6')] }),
      rule('r6', { active: false, actions: [{ kind: 'loseMatch', seat: 0 }] }),
    ]).filter((row) => row.check === 'rules.neverSwitchedOn' || row.check === 'rules.runsInLoop');
    // r1 reaches the r3-r4 loop without closing it; a skipped rule runs nothing.
    expect(rows.map((row) => [row.check, row.to])).toEqual([
      ['rules.runsInLoop', { kind: 'rule', rule: 'r3', line: { list: 'actions', index: 0 } }],
      ['rules.runsInLoop', { kind: 'rule', rule: 'r4', line: { list: 'actions', index: 0 } }],
      ['rules.neverSwitchedOn', { kind: 'rule', rule: 'r6' }],
    ]);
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
      { id: 'gp200', kind: 'people' },
      { id: 'gp201', kind: 'people' },
      { id: 'gp202', kind: 'people' },
    ];
    const units = [
      { id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, profession: 'carrier', group: 'gp200' },
    ];
    const rows = trapRows(
      [
        rule('r1', {
          conditions: [
            { kind: 'groupGone', group: 'gp200' },
            { kind: 'groupGone', group: 'gp201' },
            { kind: 'groupGone', group: 'gp202' },
            // A line that reads or spares the untagged takes none of them.
            { kind: 'groupGone', group: 'untaggedVehicles' },
          ],
          actions: [
            { kind: 'removeGroup', group: 'untaggedPeople' },
            { kind: 'damageBuildingsInArea', seat: 0, area: 'a1', amount: 5, except: 'untaggedBuildings' },
            { kind: 'setBuildingLevel', buildings: 'untaggedBuildings', level: 1 },
            { kind: 'equipPeople', people: 'untaggedPeople', good: 'mead' },
          ],
        }),
        rule('r2', {
          actions: [
            {
              kind: 'spawnPeople',
              seat: 0,
              figure: { profession: 'carrier' },
              point: 'p1',
              into: 'gp202',
              behavior: [],
              count: 1,
            },
          ],
        }),
      ],
      {
        groups,
        units,
        places: [
          { id: 'p1', kind: 'point', hx: 3, hy: 3 },
          { id: 'a1', kind: 'area', hx: 3, hy: 3, range: 2 },
        ],
      },
    ).filter((row) => row.check !== 'rules.unusedPlace');
    expect(rows.map((row) => [row.check, row.to])).toEqual([
      ['rules.emptyGroupDied', { kind: 'rule', rule: 'r1', line: { list: 'conditions', index: 1 } }],
      ['rules.untaggedGroup', { kind: 'rule', rule: 'r1', line: { list: 'actions', index: 0 } }],
      ['rules.untaggedGroup', { kind: 'rule', rule: 'r1', line: { list: 'actions', index: 2 } }],
      ['rules.untaggedGroup', { kind: 'rule', rule: 'r1', line: { list: 'actions', index: 3 } }],
    ]);
  });

  it('names a wait for any kind of group to be gone where nothing fills the group', () => {
    const groups = [
      { id: 'gb300', kind: 'buildings' },
      { id: 'gb301', kind: 'buildings' },
      { id: 'gv60', kind: 'vehicles' },
    ];
    const units = [
      { id: 'u1', kind: 'building', hx: 2, hy: 2, seat: 0, houseType: 'farm', set: 'viking', group: 'gb300' },
    ];
    const gone = (group: string) => ({ kind: 'groupGone', group });
    const rows = trapRows([rule('r1', { conditions: [gone('gb300'), gone('gb301'), gone('gv60')] })], {
      groups,
      units,
    }).filter((row) => row.check === 'rules.emptyGroupDied');
    expect(rows.map((row) => row.to)).toEqual([
      { kind: 'rule', rule: 'r1', line: { list: 'conditions', index: 1 } },
      { kind: 'rule', rule: 'r1', line: { list: 'conditions', index: 2 } },
    ]);
  });

  it('names a tribute opened without a price after it, in its rule or another, which counts as paid at once', () => {
    const open = (tribute: string) => ({ kind: 'openTribute', tribute, from: 0, to: 0, text: null });
    const price = (tribute: string) => ({ kind: 'addTributeGoods', tribute, good: 'wood', amount: 5 });
    const rows = trapRows(
      [
        rule('r1', { actions: [open('tr1'), price('tr1')] }),
        rule('r2', { actions: [price('tr2'), open('tr2')] }),
        rule('r3', { actions: [open('tr3')] }),
        // A converted map often prices a tribute in the rule its opening switches on.
        rule('r4', { actions: [open('tr4'), { kind: 'switchOnRule', rule: 'r5' }] }),
        rule('r5', { active: false, actions: [price('tr4')] }),
        rule('r6', { active: false, skip: true, actions: [price('tr3')] }),
      ],
      { tributes: [{ id: 'tr1' }, { id: 'tr2' }, { id: 'tr3' }, { id: 'tr4' }] },
    ).filter((row) => row.check === 'rules.tributeWithoutGoods');
    expect(rows.map((row) => row.to)).toEqual([
      { kind: 'rule', rule: 'r2', line: { list: 'actions', index: 1 } },
      { kind: 'rule', rule: 'r3', line: { list: 'actions', index: 0 } },
    ]);
  });

  it('names a signal for a seat whose computer plan does not wait for it, which the game drops', () => {
    const signal = (seat: number, id: string) => ({ kind: 'setSignal', seat, signal: id, raised: true });
    const plan = {
      seat: 1,
      conditions: [{ kind: 'signalRaised', signal: 'sg1' }],
      tasks: [],
    };
    const rows = trapRows([rule('r1', { actions: [signal(1, 'sg1'), signal(1, 'sg2'), signal(0, 'sg1')] })], {
      seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red', { control: 'computer' })],
      signals: [{ id: 'sg1' }, { id: 'sg2' }],
      computer: [plan],
    }).filter((row) => row.check === 'rules.signalUnheard');
    expect(rows.map((row) => row.to)).toEqual([
      { kind: 'rule', rule: 'r1', line: { list: 'actions', index: 1 } },
      { kind: 'rule', rule: 'r1', line: { list: 'actions', index: 2 } },
    ]);
  });

  it('names a rule that waits for itself and a move that ends inside the area it empties', () => {
    const places = [
      { id: 'a1', kind: 'area', hx: 10, hy: 10, range: 3 },
      { id: 'p1', kind: 'point', hx: 11, hy: 10 },
      { id: 'p2', kind: 'point', hx: 20, hy: 10 },
    ];
    const move = (destination: string) => ({
      kind: 'teleportSeatFromArea',
      seat: 0,
      area: 'a1',
      destination,
    });
    const rows = trapRows(
      [
        rule('r1', {
          conditions: [
            { kind: 'ruleHolds', rule: 'r1' },
            { kind: 'ruleHolds', rule: 'r2' },
          ],
          actions: [move('p1'), move('p2')],
        }),
        // Under `any` another condition decides the rule, so reading itself is no trap.
        rule('r2', {
          require: 'any',
          conditions: [{ kind: 'ruleHolds', rule: 'r2' }, { kind: 'always' }],
        }),
      ],
      { places },
    );
    expect(rows.map((row) => [row.check, row.to])).toEqual([
      ['rules.readsItself', { kind: 'rule', rule: 'r1', line: { list: 'conditions', index: 0 } }],
      ['rules.movedWithinArea', { kind: 'rule', rule: 'r1', line: { list: 'actions', index: 0 } }],
    ]);
  });

  it('names a condition on a counter nothing changes and a shared counter no sub-map names', () => {
    const is = (counter: string) => ({ kind: 'counterIs', counter, comparison: 'atLeast', value: 1 });
    const rows = trapRows(
      [
        rule('r1', { conditions: [is('ct1'), is('ct2'), is('sc1')] }),
        rule('r2', { actions: [{ kind: 'addToCounter', counter: 'ct2', amount: 1 }] }),
        rule('r3', { actions: [{ kind: 'setCounter', counter: 'sc1', value: 1 }] }),
      ],
      {
        counters: [
          { id: 'ct1', start: 0 },
          { id: 'ct2', start: 0 },
        ],
        sharedCounters: [{ id: 'sc1', start: 0 }],
      },
    );
    const at = (index: number) => ({ kind: 'rule', rule: 'r1', line: { list: 'conditions', index } });
    expect(rows.map((row) => [row.check, row.to])).toEqual([
      ['rules.counterNeverChanges', at(0)],
      ['rules.sharedOnlyMain', at(2)],
    ]);
  });

  it('takes a counter a computer plan of a sub-map compares as used there', () => {
    const adds = rule('r1', { actions: [{ kind: 'addToCounter', counter: 'sc1', amount: 1 }] });
    const script = scriptWith([adds], { sharedCounters: [{ id: 'sc1', start: 0 }] });
    const condition = { id: 'c2', kind: 'counterIs', counter: 'sc1', comparison: 'atLeast', value: 3 };
    const base = rulesScript();
    const found = (added: readonly object[]) => {
      const inside = ScriptDocument.parse({
        ...base,
        header: { ...base.header, subMap: SUB_MAP },
        computer: base.computer.map((seat) => ({ ...seat, conditions: [...seat.conditions, ...added] })),
      });
      return checked(openWithScript(script, inside).model).map(({ check }) => check);
    };
    expect(found([])).toContain('rules.sharedOnlyMain');
    expect(found([condition])).not.toContain('rules.sharedOnlyMain');
  });

  it('names a journey to another map only on a map listed for multiplayer', () => {
    const journey = (types: ListingType[]) => {
      const model = mapOf(scriptWith([rule('r1', { actions: [{ kind: 'returnToMainMap' }] })]));
      model.setMeta({ ...model.meta, listing: { ...model.meta.listing, types } }, ['seats']);
      return checked(model).filter((row) => row.check === 'rules.travelOnMultiplayer');
    };
    expect(journey(['userSinglePlayer'])).toEqual([]);
    expect(journey(['userMultiplayer'])).toMatchObject([
      { to: { rule: 'r1', line: { list: 'actions', index: 0 } } },
    ]);
  });

  it('names a count that takes out of every group what the seat placed in groups', () => {
    const groups = [
      { id: 'gb300', kind: 'buildings' },
      { id: 'gv60', kind: 'vehicles' },
      { id: 'gp200', kind: 'people' },
    ];
    const units = [
      { id: 'u1', kind: 'building', hx: 2, hy: 2, seat: 0, houseType: 'farm', set: 'viking', group: 'gb300' },
      {
        id: 'u2',
        kind: 'vehicle',
        hx: 4,
        hy: 2,
        seat: 0,
        tribe: 'viking',
        vehicleType: 'cart',
        group: 'gv60',
      },
      { id: 'u3', kind: 'person', hx: 6, hy: 2, seat: 0, profession: 'carrier', group: 'gp200' },
    ];
    const buildings = (houseType: string, into: string) => ({
      kind: 'buildingCount',
      seat: 0,
      houseType,
      count: 1,
      into,
    });
    const rows = trapRows(
      [
        rule('r1', {
          conditions: [
            buildings('farm', 'none'),
            buildings('farm', 'keep'),
            buildings('mill', 'none'),
            { kind: 'vehicleCount', seat: 0, vehicleType: 'cart', count: 1, into: 'none' },
            { kind: 'personCount', seat: 0, identity: { profession: 'carrier' }, count: 1, into: 'none' },
            { kind: 'personCount', seat: 1, identity: { profession: 'carrier' }, count: 1, into: 'none' },
          ],
        }),
      ],
      { groups, units },
    ).filter((row) => row.check === 'rules.countUngroups');
    expect(rows.map((row) => row.to?.kind === 'rule' && row.to.line?.index)).toEqual([0, 3, 4]);
  });

  it('names places and groups nothing uses, a computer plan counting, and a group of placed units not', () => {
    const script = rulesScript();
    expect(checked(mapOf(script)).filter((row) => row.check.startsWith('rules.unused'))).toEqual([]);
    const empty = { id: 'gp400', kind: 'people' } as const;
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
        subject: '/gp400',
        message: 'rules.unusedGroup',
        params: {},
        to: { kind: 'group', group: 'gp400' },
      },
    ]);
    // A route is found at its first node.
    const route = {
      id: 'rt1',
      kind: 'route',
      nodes: [
        { hx: 40, hy: 52 },
        { hx: 60, hy: 52 },
      ],
    } satisfies Place;
    const routed = findingsOf(mapOf({ ...script, places: [...script.places, route] }));
    expect(routed.find((finding) => finding.check === 'rules.unusedPlace')?.node).toEqual({ hx: 40, hy: 52 });
  });
});

describe('a check run again', () => {
  it('drops an unused group once a placed unit joins it, an edit of the units alone', () => {
    const script = rulesScript();
    const model = mapOf({ ...script, groups: [...script.groups, { id: 'gp400', kind: 'people' }] });
    const checker = createProblemChecker(
      mapChecks(model, {
        isHeadquarters: () => false,
        links: UNKNOWN_LINKS,
        houseNation: () => undefined,
        isMonster: () => false,
      }),
    );
    // As the editor does, each edit marks the checks that read the parts it changed.
    model.listen((change) => checker.markChanged(change.parts));
    const unused = () => checker.refresh(model).filter((finding) => finding.check === 'rules.unusedGroup');
    expect(unused()).toHaveLength(1);
    const { main } = model;
    const units = main.script.units.map((unit, at) =>
      at === 0 ? { ...unit, group: 'gp400' as const } : unit,
    );
    model.setDocument(null, 'script', { ...main.script, units }, ['units']);
    expect(unused()).toEqual([]);
  });

  it('reads a main building ending again once its building goes or comes back, an edit of the units alone', () => {
    const model = mapOf(rulesScript());
    const setting = { choice: 'mainBuilding', buildings: [{ seat: 1, unit: 'u2' }] } as const;
    const edit = setEnding(model.editor, model.main.script, setting, endingNames('Główny budynek'));
    model.setDocument(null, 'script', edit.script, edit.parts);
    model.setEditor(edit.editor, ['rules']);
    const checker = createProblemChecker(
      mapChecks(model, {
        isHeadquarters: () => false,
        links: UNKNOWN_LINKS,
        houseNation: () => undefined,
        isMonster: () => false,
      }),
    );
    model.listen((change) => checker.markChanged(change.parts));
    const outdated = () =>
      checker.refresh(model).filter((finding) => finding.check === 'rules.endingOutdated');
    expect(outdated()).toEqual([]);
    const written = model.main.script;
    const units = written.units.filter((unit) => unit.id !== 'u2');
    model.setDocument(null, 'script', { ...written, units }, ['units']);
    expect(outdated()).toHaveLength(1);
    model.setDocument(null, 'script', written, ['units']);
    expect(outdated()).toEqual([]);
  });
});

const WON = 'winMatch';

describe('the way to win', () => {
  const won = { kind: WON, seat: 0 };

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

  it('leaves a map listed for multiplayer to the game, which adds the last one standing', () => {
    const model = mapOf(scriptWith([rule('r1', {})], { lobby: { offers: [] } }));
    const types: ListingType[] = ['userSinglePlayer', 'userMultiplayer'];
    model.setMeta({ ...model.meta, listing: { ...model.meta.listing, types } }, ['seats']);
    expect(checked(model).map((row) => row.check)).not.toContain('rules.noWayToWin');
  });

  it('says no main building of a rival gives the human seat its win', () => {
    const base = rulesScript();
    // Without the fixture's own win, only the ending's rule can give one.
    const folders = base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.filter((each) => each.actions.every((action) => action.kind !== WON)),
    }));
    const noWin = (buildings: readonly { readonly seat: number; readonly unit: 'u2' }[]) => {
      const model = mapOf({ ...base, folders });
      const setting = { choice: 'mainBuilding', buildings } as const;
      const edit = setEnding(model.editor, model.main.script, setting, endingNames('Główny budynek'));
      model.setDocument(null, 'script', edit.script, ['units', 'rules']);
      model.setEditor(edit.editor, ['rules']);
      return checked(model).some((row) => row.check === 'rules.noWayToWin');
    };
    expect(noWin([{ seat: 1, unit: 'u2' }])).toBe(false);
    expect(noWin([{ seat: 0, unit: 'u2' }])).toBe(true);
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
