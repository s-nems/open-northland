import { MAX_LABEL_CHARS, type Rule, type ScriptDocument, type Unit } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import type { EditorDocument } from '../../../src/model/index.js';
import {
  type EndingSetting,
  mainBuildingSeats,
  readEnding,
  setEnding,
} from '../../../src/rules/script/ending.js';
import { groupMembers } from '../../../src/rules/script/groups.js';
import { setLine } from '../../../src/rules/script/lines.js';
import { defaultMainBuildings } from '../../../src/rules/script/main-building.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { editorDocument } from '../../fixtures/map.js';
import { endingNames, rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const NAMES = endingNames('Główny budynek');
const scenario = (): EditorDocument => editorDocument();
const skirmish = (): EditorDocument => ({ ...scenario(), kind: 'skirmish', ending: { choice: 'eliminate' } });

/** A headquarters of `seat` at `(hx, hy)`. */
const headquarters = (id: Unit['id'], seat: number, hx: number, extra: object = {}): Unit =>
  ({ id, kind: 'building', hx, hy: hx, seat, houseType: 'viking hq', set: 'viking', ...extra }) as Unit;

/** {@link rulesScript}, whose seat 1 has `u2` alone in group gb300, with a headquarters for seats 0
 *  (`u10`) and 2 (`u11`) in no group, and a hut `u12` of seat 2. */
function buildingsScript(): ScriptDocument {
  const script = rulesScript();
  const hut = { ...headquarters('u12', 2, 14), houseType: 'viking hut' } as Unit;
  return { ...script, units: [...script.units, headquarters('u10', 0, 10), headquarters('u11', 2, 12), hut] };
}

const mainBuildings = (...pairs: [number, Unit['id']][]): EndingSetting => ({
  choice: 'mainBuilding',
  buildings: pairs.map(([seat, unit]) => ({ seat, unit })),
});
const groupOf = (script: ScriptDocument, unit: Unit['id']) => {
  const placed = script.units.find((each) => each.id === unit);
  return placed !== undefined && 'group' in placed ? placed.group : undefined;
};
const endingRules = (script: ScriptDocument) => script.folders.at(-1)?.rules ?? [];

describe('the main building ending', () => {
  it('loses each seat once its building falls, and wins the human seat once every rival lost', () => {
    const edit = setEnding(
      scenario(),
      buildingsScript(),
      mainBuildings([0, 'u10'], [1, 'u2'], [2, 'u11']),
      NAMES,
    );
    const own = (unit: Unit['id']) => groupOf(edit.script, unit);
    expect(own('u2')).toBe('gb300');
    expect(edit.script.groups.filter((group) => group.id === own('u10') || group.id === own('u11'))).toEqual([
      { id: own('u10'), kind: 'buildings', label: 'Główny budynek 0' },
      { id: own('u11'), kind: 'buildings', label: 'Główny budynek 2' },
    ]);
    const [human, first, second, win] = endingRules(edit.script);
    expect(endingRules(edit.script).map((rule) => [rule.conditions, rule.actions])).toEqual([
      [[{ kind: 'groupGone', group: own('u10') }], [{ kind: 'loseMatch', seat: 0 }]],
      [[{ kind: 'groupGone', group: 'gb300' }], [{ kind: 'loseMatch', seat: 1 }]],
      [[{ kind: 'groupGone', group: own('u11') }], [{ kind: 'loseMatch', seat: 2 }]],
      [
        [
          { kind: 'ruleLastHeld', rule: first?.id },
          { kind: 'ruleLastHeld', rule: second?.id },
        ],
        [{ kind: 'winMatch', seat: 0 }],
      ],
    ]);
    expect([human, win].every((rule) => rule?.active === true && rule.require === 'all')).toBe(true);
    expect(edit.parts).toEqual(['units', 'rules']);
    expect(readEnding(edit.editor, edit.script)).toEqual({
      choice: 'mainBuilding',
      setting: mainBuildings([0, 'u10'], [1, 'u2'], [2, 'u11']),
      written: 'current',
      waiting: false,
    });
    expect(canonicalScript(edit.script)).toStrictEqual(edit.script);
  });

  it('loses seats that share a building together, and names no winner on a skirmish', () => {
    const edit = setEnding(
      skirmish(),
      buildingsScript(),
      mainBuildings([0, 'u10'], [1, 'u2'], [2, 'u2']),
      NAMES,
    );
    expect(endingRules(edit.script).map((rule) => [rule.conditions, rule.actions])).toEqual([
      [[{ kind: 'groupGone', group: groupOf(edit.script, 'u10') }], [{ kind: 'loseMatch', seat: 0 }]],
      [[{ kind: 'groupGone', group: 'gb300' }], [{ kind: 'loseMatch', seat: 1 }]],
      [[{ kind: 'groupGone', group: 'gb300' }], [{ kind: 'loseMatch', seat: 2 }]],
    ]);
    expect(readEnding(edit.editor, edit.script)).toMatchObject({
      setting: mainBuildings([0, 'u10'], [1, 'u2'], [2, 'u2']),
      written: 'current',
    });
  });

  it('starts from each seat’s first headquarters, keeping a building already chosen', () => {
    const script = buildingsScript();
    const players = { seats: [0, 1, 2], winner: null };
    const isHeadquarters = (house: { readonly houseType: string }) => house.houseType === 'viking hq';
    expect(defaultMainBuildings(script, players, isHeadquarters, [{ seat: 2, unit: 'u12' }])).toEqual([
      { seat: 0, unit: 'u10' },
      { seat: 1, unit: 'u2' },
      { seat: 2, unit: 'u12' },
    ]);
  });

  it('moves a building out of a group of other units, and a new choice through the seat’s own group', () => {
    const base = buildingsScript();
    const crowded = {
      ...base,
      units: base.units.map((unit) =>
        unit.id === 'u11' || unit.id === 'u12' ? { ...unit, group: 'gb300' } : unit,
      ),
    } as ScriptDocument;
    const crowdedEdit = setEnding(skirmish(), crowded, mainBuildings([2, 'u11']), NAMES);
    expect(crowdedEdit.moved).toEqual([{ unit: 'u11', from: 'gb300' }]);
    expect(
      groupMembers(crowdedEdit.script.units)
        .get('gb300')
        ?.map((unit) => unit.id),
    ).toEqual(['u2', 'u12']);

    const first = setEnding(skirmish(), base, mainBuildings([0, 'u10'], [2, 'u11']), NAMES);
    const seatTwo = groupOf(first.script, 'u11');
    const changed = setEnding(first.editor, first.script, mainBuildings([0, 'u10'], [2, 'u12']), NAMES);
    expect(groupOf(changed.script, 'u12')).toBe(seatTwo);
    expect(groupOf(changed.script, 'u11')).toBeUndefined();
    expect(endingRules(changed.script).map((rule) => rule.id)).toEqual(
      endingRules(first.script).map((rule) => rule.id),
    );
    expect(changed.script.groups).toHaveLength(first.script.groups.length);
  });

  it('reads a fallen building as outdated, and an author’s change of its rules or group as edited', () => {
    const first = setEnding(skirmish(), buildingsScript(), mainBuildings([0, 'u10'], [2, 'u11']), NAMES);
    const gone = { ...first.script, units: first.script.units.filter((unit) => unit.id !== 'u11') };
    expect(readEnding(first.editor, gone)).toMatchObject({
      written: 'outdated',
      setting: mainBuildings([0, 'u10']),
    });
    const rewritten = setEnding(first.editor, gone, mainBuildings([0, 'u10']), NAMES);
    expect(endingRules(rewritten.script)).toHaveLength(1);
    expect(readEnding(rewritten.editor, rewritten.script).written).toBe('current');
    // The group the ending made for the fallen building goes with its rule.
    expect(rewritten.script.groups.map((group) => group.label)).not.toContain('Główny budynek 2');
    expect(rewritten.script.groups).toHaveLength(first.script.groups.length - 1);

    const joined = {
      ...first.script,
      units: first.script.units.map((unit) =>
        unit.id === 'u12' ? { ...unit, group: groupOf(first.script, 'u11') } : unit,
      ),
    } as ScriptDocument;
    expect(readEnding(first.editor, joined).written).toBe('edited');
    const [rule] = endingRules(first.script);
    if (rule === undefined) throw new Error('no ending rule');
    // A seat the map leaves closed is no seat the ending names.
    const closed = withRule(first.script, rule.id, (held) => ({
      ...held,
      actions: [{ kind: 'loseMatch', seat: 7 }],
    }));
    expect(readEnding(first.editor, closed).written).toBe('outdated');
    const repeated = withRule(first.script, rule.id, (held) => ({ ...held, repeat: true }));
    expect(readEnding(first.editor, repeated).written).toBe('edited');
  });

  it('reads a seat that joined since as outdated, giving it its headquarters but not a seat left without one', () => {
    const isHeadquarters = (house: { readonly houseType: string }) => house.houseType === 'viking hq';
    const first = setEnding(scenario(), buildingsScript(), mainBuildings([0, 'u10'], [1, 'u2']), NAMES);
    expect(first.editor.ending.seats).toEqual([0, 1, 2]);
    expect(readEnding(first.editor, first.script).written).toBe('current');
    const joined: ScriptDocument = {
      ...first.script,
      seats: [...first.script.seats, { seat: 3, control: 'computer', tribe: 'viking', color: 'green' }],
      units: [...first.script.units, headquarters('u13', 3, 16)],
    };
    const reading = readEnding(first.editor, joined);
    expect(reading).toMatchObject({ written: 'outdated', setting: mainBuildings([0, 'u10'], [1, 'u2']) });
    const players = mainBuildingSeats('scenario', joined);
    if (players === null || reading.setting?.choice !== 'mainBuilding')
      throw new Error('no main building ending');
    const buildings = defaultMainBuildings(
      joined,
      players,
      isHeadquarters,
      reading.setting.buildings,
      first.editor.ending.seats,
    );
    // Seat 2 was left without a main building; seat 3 joined and gets its headquarters.
    expect(buildings).toEqual([
      { seat: 0, unit: 'u10' },
      { seat: 1, unit: 'u2' },
      { seat: 3, unit: 'u13' },
    ]);
    const again = setEnding(first.editor, joined, { choice: 'mainBuilding', buildings }, NAMES);
    expect(readEnding(again.editor, again.script).written).toBe('current');
    expect(endingRules(again.script).at(-1)?.conditions).toHaveLength(2);
  });

  it('counts the lines of other rules a dropped rule of the ending empties', () => {
    const first = setEnding(
      scenario(),
      buildingsScript(),
      mainBuildings([0, 'u10'], [1, 'u2'], [2, 'u11']),
      NAMES,
    );
    const seatTwo = endingRules(first.script).find(
      (rule) => rule.actions[0]?.kind === 'loseMatch' && rule.actions[0].seat === 2,
    );
    if (seatTwo === undefined) throw new Error('no rule of seat 2');
    const named = setLine(first.script, 'r4', 0, {
      list: 'conditions',
      line: { kind: 'ruleLastHeld', rule: seatTwo.id },
    });
    const dropped = setEnding(first.editor, named.script, mainBuildings([0, 'u10'], [1, 'u2']), NAMES);
    expect(dropped.removed).toEqual({ folder: null, lines: 1, rows: 0 });
    expect(ruleOf(dropped.script, 'r4').conditions[0]).toEqual({ kind: 'ruleLastHeld', rule: null });
  });

  it('watches a building through a new group where its seat’s group is named outside the ending', () => {
    const first = setEnding(skirmish(), buildingsScript(), mainBuildings([2, 'u11']), NAMES);
    const watched = groupOf(first.script, 'u11');
    const [start, ...rest] = first.script.folders;
    if (start === undefined || watched === undefined) throw new Error('no folders');
    const elsewhere: Rule = {
      id: 'r50',
      active: true,
      require: 'all',
      conditions: [{ kind: 'groupGone', group: watched }],
      actions: [],
    };
    const named = { ...first.script, folders: [{ ...start, rules: [...start.rules, elsewhere] }, ...rest] };
    const changed = setEnding(first.editor, named, mainBuildings([2, 'u12']), NAMES);
    expect(groupOf(changed.script, 'u11')).toBe(watched);
    expect(groupOf(changed.script, 'u12')).not.toBe(watched);
  });

  it('keeps an empty folder where no seat has a building, which reads as written', () => {
    const none = setEnding(skirmish(), buildingsScript(), mainBuildings([0, 'u99']), NAMES);
    expect(none.script.folders.slice(0, -1)).toEqual(buildingsScript().folders);
    expect(endingRules(none.script)).toEqual([]);
    expect(readEnding(none.editor, none.script)).toMatchObject({
      setting: mainBuildings(),
      written: 'current',
    });
  });

  it('leaves the last chosen building in its group, and watches none through a group of each seat', () => {
    const base = buildingsScript();
    const shared = {
      ...base,
      units: base.units.map((unit) => (unit.id === 'u11' ? { ...unit, group: 'gb300' } : unit)),
    } as ScriptDocument;
    const both = setEnding(skirmish(), shared, mainBuildings([1, 'u2'], [2, 'u11']), NAMES);
    expect(both.moved).toEqual([{ unit: 'u2', from: 'gb300' }]);
    expect(groupOf(both.script, 'u11')).toBe('gb300');

    const perSeat = {
      ...base,
      groups: base.groups.map((group) => (group.id === 'gb300' ? { ...group, perSeat: true } : group)),
    } as ScriptDocument;
    const own = setEnding(skirmish(), perSeat, mainBuildings([1, 'u2']), NAMES);
    expect(own.moved).toEqual([{ unit: 'u2', from: 'gb300' }]);
    expect(endingRules(own.script)[0]?.conditions).toEqual([
      { kind: 'groupGone', group: groupOf(own.script, 'u2') },
    ]);
  });

  it('takes a new group for a new choice where the seat’s group trades or was renamed, and clips its name', () => {
    const long = { folder: 'Główny budynek', group: () => 'g'.repeat(MAX_LABEL_CHARS + 1) };
    const first = setEnding(skirmish(), buildingsScript(), mainBuildings([2, 'u11']), long);
    const watched = groupOf(first.script, 'u11');
    expect(first.script.groups.find((group) => group.id === watched)?.label).toHaveLength(MAX_LABEL_CHARS);
    for (const change of [
      { trades: [{ give: { good: 'wood', amount: 1 }, take: { good: 'gold', amount: 1 } }] },
      { label: 'Kwatera' },
    ]) {
      const script = {
        ...first.script,
        groups: first.script.groups.map((group) => (group.id === watched ? { ...group, ...change } : group)),
      } as ScriptDocument;
      const changed = setEnding(first.editor, script, mainBuildings([2, 'u12']), long);
      expect(groupOf(changed.script, 'u11')).toBe(watched);
      expect(groupOf(changed.script, 'u12')).not.toBe(watched);
    }
  });
});
