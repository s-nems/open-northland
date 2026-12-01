import type { MetaDocument, ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { openMapModel } from '../../src/model/index.js';
import { seatControl } from '../../src/players/control.js';
import { stanceOf } from '../../src/players/relations.js';
import { readEnding, setEnding } from '../../src/rules/script/ending.js';
import { changeKind, commitKindChange } from '../../src/texts/kind.js';
import { openedFixture } from '../fixtures/map.js';
import { heldPlan, playersScript, seatRow } from '../fixtures/players.js';
import { canonicalMeta, canonicalScript } from '../support/canonical-script.js';

const LABEL = (choice: string): string => `Koniec: ${choice}`;
const ROOM = ['human', 'computer', 'none'] as const;
const scenario = (fields: Partial<MetaDocument> = {}): MetaDocument => ({
  ...openedFixture().map.meta,
  ...fields,
});
const skirmish = (fields: Partial<MetaDocument> = {}): MetaDocument =>
  scenario({
    kind: 'skirmish',
    ending: { choice: 'eliminate' },
    listing: { types: ['userMultiplayer', 'userSinglePlayer'], multiplayerOnly: true },
    ...fields,
  });
const controls = (script: ScriptDocument) => script.seats.map((entry) => seatControl(script, entry));

/** A skirmish of five seats: two the room chooses (0 and 1, a team), the computer (2), the map's plan
 *  (3) and a closed one (4); its room locks the colors and its victory table ends on 300 wood. */
function skirmishScript(): ScriptDocument {
  return playersScript({
    seats: [
      seatRow(0, 'blue'),
      seatRow(1, 'red'),
      seatRow(2, 'yellow'),
      seatRow(3, 'green'),
      seatRow(4, 'grey', { control: 'none' }),
    ],
    lobby: {
      offers: [
        { seat: 0, allowed: ROOM },
        { seat: 1, allowed: ROOM },
        { seat: 2, allowed: ['computer'] },
        { seat: 3, allowed: ['computer'] },
      ],
      fixedColors: true,
    },
    victory: [{ kind: 'goods', goods: [{ good: 'wood', amount: 300 }] }, { kind: 'wonByRule' }],
    relations: [
      { from: 0, to: 1, stance: 'friend' },
      { from: 1, to: 0, stance: 'friend' },
      { from: 0, to: 2, stance: 'enemy' },
    ],
    computer: [heldPlan(3)],
  });
}

/** A scenario of three seats: the human player (0), allied with seat 1 and locked so, and the computer
 *  (2), neutral toward both. */
function scenarioScript(): ScriptDocument {
  return playersScript({
    seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red'), seatRow(2, 'yellow')],
    relations: [
      { from: 0, to: 1, stance: 'friend' },
      { from: 1, to: 0, stance: 'friend' },
      { from: 1, to: 2, stance: 'neutral' },
    ],
    relationFlags: [
      { kind: 'locked', a: 0, b: 1 },
      { kind: 'hidden', a: 1, b: 2 },
    ],
  });
}

describe('changing the kind of a map', () => {
  it('turns a skirmish into a scenario: one person, no lobby, the goal row become the rule', () => {
    const meta = skirmish({ ending: { choice: 'goods' } });
    const change = changeKind(meta, skirmishScript(), 'scenario', LABEL);
    expect(change.meta.kind).toBe('scenario');
    expect(change.meta.listing).toEqual({ types: ['userSinglePlayer'] });
    expect(controls(change.script)).toEqual(['human', 'computer', 'computer', 'mapAi', 'closed']);
    expect(change.controls).toEqual([
      { seat: 0, from: 'room', to: 'human' },
      { seat: 1, from: 'room', to: 'computer' },
    ]);
    expect('lobby' in change.script).toBe(false);
    expect(change.script.victory).toEqual([]);
    expect([change.victoryRows, change.fixedColors]).toEqual([1, true]);
    // The goods row became the rule of the same choice, in a folder of its own.
    expect(change.meta.ending).toEqual({ choice: 'goods', folder: 'f2' });
    expect(readEnding(change.meta, change.script)).toMatchObject({
      setting: { choice: 'goods', goods: [{ good: 'wood', amount: 300 }] },
      written: 'current',
    });
    // The grid shows what the teams give: hostile between teams, the team friendly.
    expect([
      stanceOf(change.script, 0, 1),
      stanceOf(change.script, 1, 2),
      stanceOf(change.script, 3, 4),
    ]).toEqual(['friend', 'enemy', 'enemy']);
    expect(change.script.computer).toEqual(skirmishScript().computer);
    expect(canonicalScript(change.script)).toStrictEqual(change.script);
    expect(canonicalMeta(change.meta)).toStrictEqual(change.meta);
  });

  it('turns a scenario into a skirmish: the room chooses, teams decide the stances, the rule a row', () => {
    const base = scenarioScript();
    const goods = setEnding(
      scenario(),
      base,
      { choice: 'goods', goods: [{ good: 'wood', amount: 200 }] },
      LABEL('goods'),
    );
    const change = changeKind(goods.meta, goods.script, 'skirmish', LABEL);
    expect(change.meta.listing.types).toEqual(['userMultiplayer', 'userSinglePlayer']);
    expect(controls(change.script)).toEqual(['room', 'computer', 'computer']);
    expect(change.script.lobby?.offers).toEqual([{ seat: 0, allowed: ROOM }]);
    // Seat 1 and 2 are in no team together: the neutral stances turn hostile and their lock goes.
    expect([
      stanceOf(change.script, 1, 2),
      stanceOf(change.script, 2, 1),
      stanceOf(change.script, 0, 1),
    ]).toEqual(['enemy', 'enemy', 'friend']);
    expect([change.stances, change.relationFlags]).toEqual([4, 1]);
    expect(change.script.relationFlags).toEqual([{ kind: 'locked', a: 0, b: 1 }]);
    expect(change.script.victory).toEqual([{ kind: 'goods', goods: [{ good: 'wood', amount: 200 }] }]);
    expect(change.ending).toEqual({
      from: 'goods',
      to: 'goods',
      removed: 'f2',
      kept: null,
      waiting: false,
      numbersLost: false,
    });
    expect(change.script.folders.map((folder) => folder.id)).toEqual(['f1']);
  });

  it('ends a skirmish made of a time limit by the last one standing, and keeps edited ending rules', () => {
    const deadline = setEnding(
      scenario(),
      scenarioScript(),
      { choice: 'timeLimit', seconds: 600, outcome: 'won' },
      LABEL('timeLimit'),
    );
    const untouched = changeKind(deadline.meta, deadline.script, 'skirmish', LABEL);
    expect(untouched.ending).toMatchObject({ from: 'timeLimit', to: 'eliminate', removed: 'f2', kept: null });
    const [first, ending] = deadline.script.folders;
    const rule = ending?.rules[0];
    if (first === undefined || ending === undefined || rule === undefined) throw new Error('no ending rule');
    const { active: _, ...off } = rule;
    const edited: ScriptDocument = {
      ...deadline.script,
      folders: [first, { ...ending, rules: [{ ...off, label: 'Mój koniec' }] }],
    };
    const kept = changeKind(deadline.meta, edited, 'skirmish', LABEL);
    expect(kept.ending).toMatchObject({ to: 'eliminate', removed: null, kept: 'f2' });
    expect(kept.script.folders.map((folder) => folder.id)).toEqual(['f1', 'f2']);
    expect(kept.meta.ending).toEqual({ choice: 'eliminate' });
  });

  it('says when the old ending held no numbers any more, so the new one is the eliminate ending', () => {
    // A scenario's goods ending waiting for players writes no rule that holds its numbers.
    const waiting = scenario({ ending: { choice: 'goods' } });
    const lost = changeKind(waiting, playersScript(), 'skirmish', LABEL);
    expect(lost.ending).toMatchObject({ from: 'goods', to: 'eliminate', numbersLost: true });
    const deadline = setEnding(
      scenario(),
      scenarioScript(),
      { choice: 'timeLimit', seconds: 600, outcome: 'won' },
      LABEL('timeLimit'),
    );
    expect(changeKind(deadline.meta, deadline.script, 'skirmish', LABEL).ending.numbersLost).toBe(false);
  });

  it('writes nothing for the kind the map has, and refuses where the ending finds no id left', () => {
    const meta = skirmish();
    const same = skirmishScript();
    const none = changeKind(meta, same, 'skirmish', LABEL);
    expect(none.meta).toBe(meta);
    expect(none.script).toBe(same);
    // „Pokonanie rywali” writes a rule into a new folder, and every folder id is taken.
    const full = { ...skirmishScript(), folders: [{ id: 'f999999999' as const, rules: [] }] };
    const refused = changeKind(meta, full, 'scenario', LABEL);
    expect(refused.refused).toBe('noFreeId');
    expect([refused.meta, refused.script]).toEqual([meta, full]);
  });

  it('is one undo step of Teksty i pliki that gives back the very documents', () => {
    const { map } = openedFixture();
    const model = openMapModel(map);
    const history = createHistory();
    const [meta, script] = [model.meta, model.main.script];
    commitKindChange(model, history, changeKind(meta, script, 'skirmish', LABEL));
    expect(model.meta.kind).toBe('skirmish');
    expect(history.nextUndo?.name.key).toBe('texts.steps.toSkirmish');
    expect(history.nextUndo?.stage).toBe('texts');
    history.undo();
    expect(model.meta).toBe(meta);
    expect(model.main.script).toBe(script);
    expect(canonicalMeta(model.meta)).toStrictEqual(canonicalMeta(map.meta));
    history.redo();
    expect(model.meta.kind).toBe('skirmish');
  });
});
