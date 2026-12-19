import type { ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { saveDocuments } from '../../../src/io/index.js';
import { type EditorDocument, writeEditorDocument } from '../../../src/model/index.js';
import type { CatalogueEntry } from '../../../src/rules/catalogue.js';
import { moveRules, replaceInRules, setRules, shiftTimes } from '../../../src/rules/script/bulk.js';
import { deleteFromScript, deleteRules } from '../../../src/rules/script/delete.js';
import { duplicateRules } from '../../../src/rules/script/duplicate.js';
import {
  commitEndingEdit,
  commitScriptAndTextsEdit,
  commitScriptEdit,
  type ScriptEdit,
  type TextScriptEdit,
} from '../../../src/rules/script/edit.js';
import { type EndingEdit, type EndingSetting, setEnding } from '../../../src/rules/script/ending.js';
import {
  addEntry,
  addLine,
  addShortcut,
  deleteLine,
  type ListedLine,
  moveAction,
  setLine,
  setShortcut,
} from '../../../src/rules/script/lines.js';
import { ownGroups } from '../../../src/rules/script/people.js';
import type { Referent } from '../../../src/rules/script/references.js';
import { addPause, setRepeat, setRequire } from '../../../src/rules/script/repeat.js';
import { setObjective } from '../../../src/rules/script/rule-texts.js';
import { addFolder, addRule, moveRule, setFolderLabel, setRule } from '../../../src/rules/script/rules.js';
import { actionRows } from '../../../src/rules/script/shortcuts.js';
import { outOfPlay, type ScriptIndex, scriptIndex } from '../../../src/rules/script/used-by.js';
import { PEOPLE } from '../../fixtures/people.js';
import { endingNames, largeScript, openWithScript, rulesScript } from '../../fixtures/rules.js';
import { canonicalMeta, canonicalScript } from '../../support/canonical-script.js';
import { SAVE_STAMP } from '../../support/save-stamps.js';

/** A scope whose script a test replaces, as the map model's scopes do. */
function scope(script: ScriptDocument): { script: ScriptDocument } {
  return { script };
}

/** Everything `index` answers about the referents and rules `script` declares, and the rules `gone`
 *  names, which an edit may have deleted. */
function answers(index: ScriptIndex, script: ScriptDocument, gone: readonly string[] = []) {
  const rules = script.folders.flatMap((folder) => folder.rules);
  const referents: Referent[] = [
    ...new Set([...rules.map((rule) => rule.id), ...gone]),
    ...script.places.map((place) => place.id),
    ...script.groups.map((group) => group.id),
    ...script.tributes.map((tribute) => tribute.id),
    ...script.signals.map((signal) => signal.id),
    ...script.seats.map((row) => row.seat),
    't1',
    'pg1',
  ];
  return {
    uses: referents.map((referent) => [referent, index.usesOf(referent)]),
    rules: rules.map((rule) => [index.rule(rule.id), index.situation(rule.id), index.namedBy(rule.id)]),
  };
}

/** The edits of a seeded walk, with how many steps each walk takes. */
const SEED = 20_261_125;
const SMALL_STEPS = 300;
const LARGE_STEPS = 20;
/** A linear congruential generator's constants (glibc's), its state kept to 31 bits. */
const LCG_MULTIPLIER = 1_103_515_245;
const LCG_INCREMENT = 12_345;
const LCG_MODULUS = 2 ** 31;
/** Its low bits repeat quickly, so a draw reads the high ones. */
const LCG_DROPPED_BITS = 2 ** 16;

/** A seeded stream of whole numbers below a bound. */
function draws(seed: number): (bound: number) => number {
  let state = seed;
  return (bound) => {
    state = (state * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
    return Math.floor(state / LCG_DROPPED_BITS) % bound;
  };
}

/** The endings the walk sets, each a choice with numbers a scenario's rule holds. */
const ENDINGS: readonly EndingSetting[] = [
  { choice: 'eliminate' },
  { choice: 'ownRules' },
  { choice: 'goods', goods: [{ good: 'wood', amount: 200 }] },
  { choice: 'soldiers', amount: 40 },
  { choice: 'timeLimit', seconds: 3600, outcome: 'lost' },
  // The only ending that moves units and adds groups: one seat's building, then one two seats share.
  { choice: 'mainBuilding', buildings: [{ seat: 1, unit: 'u2' }] },
  {
    choice: 'mainBuilding',
    buildings: [
      { seat: 0, unit: 'u2' },
      { seat: 1, unit: 'u2' },
    ],
  },
];

/** Picker entries the walk adds: a time, a condition, an action, one that writes a shortcut both ways
 *  and a shortcut's own entry. */
const ENTRIES: readonly CatalogueEntry[] = [
  { table: 'goals', kind: 'timePassed' },
  { table: 'goals', kind: 'seatDefeated' },
  { table: 'results', kind: 'sendGroup' },
  { table: 'results', kind: 'setStance' },
  { table: 'shortcuts', kind: 'unlockHouse' },
];

/** An edit of the script alone, or with the editor's document or the texts. */
type MapEdit = ScriptEdit | EndingEdit | TextScriptEdit;

/** One edit of the map chosen by `draw`, as the stage would make it; undefined for an edit the script
 *  has nothing to make it on. */
function randomEdit(
  { editor }: { readonly editor: EditorDocument },
  script: ScriptDocument,
  strings: TextsDocument,
  draw: (bound: number) => number,
): MapEdit | undefined {
  const pick = <Item>(items: readonly Item[]): Item | undefined => items[draw(items.length)];
  const rules = script.folders.flatMap((folder) => folder.rules);
  const rule = pick(rules);
  const folder = pick(script.folders);
  if (rule === undefined || folder === undefined) return undefined;
  const other = pick(rules)?.id ?? rule.id;
  const lines: readonly ListedLine[] = [
    { list: 'conditions', line: { kind: 'timePassed', seconds: 30 } },
    { list: 'conditions', line: { kind: 'randomTimePassed', seconds: 90 } },
    { list: 'conditions', line: { kind: 'ruleLastHeld', rule: other } },
    { list: 'conditions', line: { kind: 'groupInArea', group: 'gp200', area: 'a1' } },
    { list: 'actions', line: { kind: 'switchOnRule', rule: other } },
    { list: 'actions', line: { kind: 'sendGroup', group: 'gp200', destination: 'p1' } },
    { list: 'actions', line: { kind: 'setStance', from: 0, to: 2, stance: 'enemy' } },
  ];
  const list = draw(2) === 0 ? 'conditions' : 'actions';
  const things = [...script.places, ...script.groups, ...script.tributes, ...script.signals];
  const switchOn = rule.actions.findIndex((line) => line.kind === 'switchOnRule');
  const rows = actionRows(rule.actions, ownGroups(script));
  const row = pick(rows);
  const selection = rules.filter(() => draw(3) === 0).map((one) => one.id);
  switch (draw(25)) {
    case 0:
      return addRule(script, { folder: folder.id, at: draw(folder.rules.length + 1) });
    case 1: {
      const inFolder = folder.rules.includes(rule) ? 0 : 1;
      return moveRule(script, rule.id, { folder: folder.id, at: draw(folder.rules.length + inFolder) });
    }
    case 2:
      return setRule(
        script,
        rule.id,
        pick([
          { setting: 'skip', value: draw(2) === 0 },
          { setting: 'active', value: draw(2) === 0 },
          { setting: 'label', value: pick(['', 'Fala']) },
        ] as const) ?? { setting: 'active', value: true },
      );
    case 3:
      return setRepeat(script, rule.id, draw(2) === 0);
    case 4:
      return setRequire(script, rule.id, pick(['all', 'any', 'half', 'none'] as const) ?? 'all');
    case 5: {
      const line = pick(lines);
      return line === undefined ? undefined : addLine(script, rule.id, line);
    }
    case 6:
      if (list === 'actions')
        return row === undefined ? undefined : deleteLine(script, rule.id, list, row.index);
      return rule[list].length === 0 ? undefined : deleteLine(script, rule.id, list, draw(rule[list].length));
    case 7:
      return switchOn < 0 || rows.every((one) => one.index !== switchOn)
        ? undefined
        : setLine(script, rule.id, switchOn, {
            list: 'actions',
            line: { kind: 'switchOnRule', rule: other },
          });
    case 8: {
      if (row === undefined) return undefined;
      const rest = actionRows(
        [...rule.actions.slice(0, row.index), ...rule.actions.slice(row.index + row.count)],
        ownGroups(script),
      );
      const to = pick([...rest.map((one) => one.index), rule.actions.length - row.count]) ?? 0;
      return moveAction(script, rule.id, row.index, to);
    }
    case 9:
      return rules.length < 2
        ? undefined
        : deleteRules(script, [rule.id], draw(2) === 0 ? 'clear' : 'remove');
    case 10: {
      const thing = pick(things);
      return thing === undefined ? undefined : deleteFromScript(script, thing.id);
    }
    case 11:
      return addFolder(script, draw(script.folders.length + 1));
    case 12:
      return setFolderLabel(script, folder.id, pick(['', 'Fale']));
    case 13:
      return duplicateRules(script, draw(2) === 0 ? [rule.id] : selection);
    case 14:
      return moveRules(script, selection, folder.id);
    case 15:
      return setRules(script, selection, {
        setting: draw(2) === 0 ? 'active' : 'skip',
        value: draw(2) === 0,
      });
    case 16:
      return replaceInRules(script, selection, draw(3), draw(3), PEOPLE);
    case 17:
      return script.places.some((place) => place.id === 'a2') &&
        script.places.some((place) => place.id === 'a1')
        ? replaceInRules(script, selection, 'a1', 'a2', PEOPLE)
        : undefined;
    case 18:
      return shiftTimes(script, selection, pick([-120, 60, 600]) ?? 0);
    case 19:
      return addShortcut(script, rule.id, 'bothWays', {
        kind: 'setStance',
        from: 1,
        to: 2,
        stance: 'friend',
      });
    case 20:
      return row?.shortcut === null || row === undefined
        ? undefined
        : setShortcut(script, rule.id, row.index, draw(2) === 0);
    case 21: {
      const entry = pick(ENTRIES);
      return entry === undefined ? undefined : addEntry(script, rule.id, entry);
    }
    case 22:
      return addPause(script, rule.id);
    case 23:
      return setObjective(script, strings, rule.id, 'pol', pick(['', 'Atak', 'Fala']) ?? '');
    default: {
      const ending = pick(ENDINGS);
      return ending === undefined
        ? undefined
        : setEnding(editor, script, ending, endingNames('Koniec'), pick(['keep', 'remove'] as const));
    }
  }
}

/**
 * Walks `steps` seeded edits, undos and redos of `script` through the map model and its history, and
 * after each step checks that the index kept up answers as one built anew, and that the script in place
 * is canonical: after every step, or only after the last where reading a large script back would
 * take seconds. Undoing every step then gives the documents as they were loaded.
 */
function walk(script: ScriptDocument, steps: number, canonicalEach: 'step' | 'walk'): void {
  const { model, stored } = openWithScript(script);
  const history = createHistory({ maxSteps: steps, maxBytes: Number.POSITIVE_INFINITY });
  const index = scriptIndex(model.main);
  const draw = draws(SEED);
  const first = script.folders.flatMap((folder) => folder.rules.map((rule) => rule.id));
  for (let step = 0; step < steps; step++) {
    const choice = draw(10);
    if (choice === 0) history.undo();
    else if (choice === 1) history.redo();
    else {
      const edit = randomEdit(model, model.main.script, model.main.texts, draw);
      if (edit !== undefined && 'baseEditor' in edit) commitEndingEdit(model, history, edit);
      else if (edit !== undefined && 'baseStrings' in edit) commitScriptAndTextsEdit(model, history, edit);
      else if (edit !== undefined) commitScriptEdit(model, history, edit);
    }
    const now = model.main.script;
    expect(answers(index, now, first)).toEqual(answers(scriptIndex(scope(now)), now, first));
    if (canonicalEach === 'step' || step === steps - 1) {
      expect(canonicalScript(now)).toStrictEqual(now);
      expect(canonicalMeta(model.meta)).toStrictEqual(model.meta);
    }
  }
  while (history.undo() !== null);
  // The store holds the editor's document the map opened with.
  const held = { ...stored, editor: writeEditorDocument(model.editor) };
  expect(saveDocuments(model, model.edited(0), held, SAVE_STAMP).writes).toEqual([]);
}

describe('script index', () => {
  it('lists the lines, goal texts and computer fields that name a thing, in run order', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.usesOf('gp200')).toEqual([
      {
        where: 'line',
        rule: 'r2',
        skipped: false,
        list: 'conditions',
        index: 0,
        kind: 'groupInArea',
        field: 'group',
      },
      {
        where: 'line',
        rule: 'r3',
        skipped: false,
        list: 'actions',
        index: 0,
        kind: 'sendGroup',
        field: 'group',
      },
      { where: 'computer', seat: 1, path: ['tasks', 1, 'into'] },
    ]);
    expect(index.usesOf('t1')).toEqual([
      {
        where: 'line',
        rule: 'r2',
        skipped: false,
        list: 'actions',
        index: 0,
        kind: 'openTribute',
        field: 'text',
      },
      { where: 'objective', rule: 'r4', skipped: false },
    ]);
    expect(index.usesOf('a2')).toEqual([
      { where: 'computer', seat: 1, path: ['idleArea'] },
      { where: 'computer', seat: 1, path: ['tasks', 0, 'area'] },
    ]);
    expect(index.usesOf(0).map((use) => use.where === 'line' && use.kind)).toEqual([
      'revealArea',
      'openTribute',
      'winMatch',
    ]);
  });

  it('counts no named form or unfilled field as a use', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.usesOf('untaggedPeople')).toEqual([]);
    expect(index.usesOf('wholeMap')).toEqual([]);
    expect(index.usesOf('none')).toEqual([]);
    expect(index.usesOf('sq1')).toEqual([
      {
        where: 'line',
        rule: 'r5',
        skipped: false,
        list: 'actions',
        index: 0,
        kind: 'setWeather',
        field: 'square',
      },
    ]);
  });

  it('lists what a rule names, each once, its goal text last', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.namedBy('r2')).toEqual(['gp200', 'a1', 'tr1', 0, 1, 't1', 'sg1', 'r3']);
    expect(index.namedBy('r4')).toEqual(['r3', 0, 't1']);
    expect(index.namedBy('r9')).toEqual([]);
  });

  it('says a rule is switched on again by a switch-on line of a rule the game plays, its own included', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.situation('r2').switchedOnAgain).toBe(true);
    expect(index.situation('r5').switchedOnAgain).toBe(true);
    // r1 is switched on by nothing; r2 is also switched off by r3, which does not count.
    expect(index.situation('r1').switchedOnAgain).toBe(false);
  });

  it('counts a computer plan that switches a rule on as bringing it into play again', () => {
    const script = rulesScript();
    const off = {
      ...script,
      folders: script.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map(({ active: _, ...rule }) =>
          rule.id === 'r1' ? rule : { ...rule, active: true as const },
        ),
      })),
    };
    const r1 = (current: ScriptDocument) =>
      current.folders.flatMap((folder) => folder.rules).find((rule) => rule.id === 'r1');
    const before = r1(off);
    if (before === undefined) throw new Error('fixture: no r1');
    expect(outOfPlay(scriptIndex(scope(off)), before)).toBe(true);
    const [plan] = off.computer;
    if (plan === undefined) throw new Error('fixture: no computer seat');
    const switched: ScriptDocument = {
      ...off,
      computer: [
        { ...plan, tasks: [...plan.tasks, { kind: 'switchOnRule', condition: 'always', rule: 'r1' }] },
      ],
    };
    const index = scriptIndex(scope(switched));
    expect(outOfPlay(index, before)).toBe(false);
    expect(index.situation('r1').switchedOnAgain).toBe(true);
  });

  it('lists the lines of a skipped rule as skipped, which switch nothing on', () => {
    const skipped = setRule(rulesScript(), 'r1', { setting: 'skip', value: true }).script;
    const index = scriptIndex(scope(skipped));
    expect(index.situation('r2').switchedOnAgain).toBe(false);
    expect(index.usesOf('r2')).toEqual([
      {
        where: 'line',
        rule: 'r1',
        skipped: true,
        list: 'actions',
        index: 2,
        kind: 'switchOnRule',
        field: 'rule',
      },
      {
        where: 'line',
        rule: 'r3',
        skipped: false,
        list: 'actions',
        index: 1,
        kind: 'switchOffRule',
        field: 'rule',
      },
    ]);
  });

  it('numbers the rules in run order from 0 across folders', () => {
    const index = scriptIndex(scope(rulesScript()));
    expect(index.rule('r4')?.run).toBe(3);
    expect(index.rule('r9')).toBeUndefined();
  });

  it('answers through seeded edits, undos and redos as an index built anew', () => {
    walk(rulesScript(), SMALL_STEPS, 'step');
  });

  it('answers at the size of the largest content script through seeded edits as one built anew', () => {
    walk(largeScript(), LARGE_STEPS, 'walk');
  });
});
