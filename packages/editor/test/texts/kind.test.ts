import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type EditableMeta, type EditorDocument, openMapModel } from '../../src/model/index.js';
import { seatControl } from '../../src/players/control.js';
import { stanceOf } from '../../src/players/relations.js';
import { readEnding, setEnding } from '../../src/rules/script/ending.js';
import { changeKind, commitKindChange } from '../../src/texts/kind.js';
import { editorDocument, openedFixture } from '../fixtures/map.js';
import { heldPlan, playersScript, seatRow } from '../fixtures/players.js';
import { endingNames } from '../fixtures/rules.js';
import { canonicalMeta, canonicalScript } from '../support/canonical-script.js';

const LABEL = (choice: string): string => `Koniec: ${choice}`;
const NAMES = (choice: string) => endingNames(LABEL(choice));
const ROOM = ['human', 'computer', 'none'] as const;
/** The meta document and the editor's of a map. */
interface Documents {
  readonly meta: EditableMeta;
  readonly editor: EditorDocument;
}
const scenario = (fields: Partial<EditorDocument> = {}): Documents => ({
  meta: openedFixture().map.meta,
  editor: { ...editorDocument(), ...fields },
});
const skirmish = (fields: Partial<EditorDocument> = {}): Documents => ({
  meta: {
    ...openedFixture().map.meta,
    listing: { types: ['userSinglePlayer', 'userMultiplayer'], multiplayerOnly: true },
  },
  editor: { ...editorDocument(), kind: 'skirmish', ending: { choice: 'eliminate' }, ...fields },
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
    const docs = skirmish({ ending: { choice: 'goods' } });
    const change = changeKind(docs.meta, docs.editor, skirmishScript(), 'scenario', NAMES);
    expect(change.editor.kind).toBe('scenario');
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
    expect(change.editor.ending).toEqual({ choice: 'goods', folder: 'f2' });
    expect(readEnding(change.editor, change.script)).toMatchObject({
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
      scenario().editor,
      base,
      { choice: 'goods', goods: [{ good: 'wood', amount: 200 }] },
      endingNames(LABEL('goods')),
    );
    const change = changeKind(scenario().meta, goods.editor, goods.script, 'skirmish', NAMES);
    expect(change.meta.listing.types).toEqual(['userSinglePlayer', 'userMultiplayer']);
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
    const { meta } = scenario();
    const deadline = setEnding(
      scenario().editor,
      scenarioScript(),
      { choice: 'timeLimit', seconds: 600, outcome: 'won' },
      endingNames(LABEL('timeLimit')),
    );
    const untouched = changeKind(meta, deadline.editor, deadline.script, 'skirmish', NAMES);
    expect(untouched.ending).toMatchObject({ from: 'timeLimit', to: 'eliminate', removed: 'f2', kept: null });
    const [first, ending] = deadline.script.folders;
    const rule = ending?.rules[0];
    if (first === undefined || ending === undefined || rule === undefined) throw new Error('no ending rule');
    const { active: _, ...off } = rule;
    const edited: ScriptDocument = {
      ...deadline.script,
      folders: [first, { ...ending, rules: [{ ...off, label: 'Mój koniec' }] }],
    };
    const kept = changeKind(meta, deadline.editor, edited, 'skirmish', NAMES);
    expect(kept.ending).toMatchObject({ to: 'eliminate', removed: null, kept: 'f2' });
    expect(kept.script.folders.map((folder) => folder.id)).toEqual(['f1', 'f2']);
    expect(kept.editor.ending).toEqual({ choice: 'eliminate' });
  });

  it('keeps the main buildings across a change of kind, the win rule only on a scenario', () => {
    const { meta } = scenario();
    const building = (id: 'u20' | 'u21', seat: number) =>
      ({ id, kind: 'building', hx: 4, hy: seat * 2, seat, houseType: 'viking hq', set: 'viking' }) as const;
    const script = { ...scenarioScript(), units: [building('u20', 0), building('u21', 2)] };
    const setting = {
      choice: 'mainBuilding',
      buildings: [
        { seat: 0, unit: 'u20' },
        { seat: 2, unit: 'u21' },
      ],
    } as const;
    const written = setEnding(scenario().editor, script, setting, endingNames(LABEL('mainBuilding')));
    const actions = (folders: ScriptDocument['folders']) =>
      folders.at(-1)?.rules.map((rule) => rule.actions[0]?.kind);
    expect(actions(written.script.folders)).toEqual(['loseMatch', 'loseMatch', 'winMatch']);
    const ids = written.script.folders.at(-1)?.rules.map((rule) => rule.id) ?? [];
    const toSkirmish = changeKind(meta, written.editor, written.script, 'skirmish', NAMES);
    expect(actions(toSkirmish.script.folders)).toEqual(['loseMatch', 'loseMatch']);
    expect(toSkirmish.script.folders.at(-1)?.rules.map((rule) => rule.id)).toEqual(ids.slice(0, -1));
    expect(readEnding(toSkirmish.editor, toSkirmish.script)).toMatchObject({ setting, written: 'current' });
    const back = changeKind(toSkirmish.meta, toSkirmish.editor, toSkirmish.script, 'scenario', NAMES);
    expect(actions(back.script.folders)).toEqual(['loseMatch', 'loseMatch', 'winMatch']);
    expect(readEnding(back.editor, back.script)).toMatchObject({ setting, written: 'current' });
    expect(back.parts).toEqual(['seats', 'rules']);
    // A group of each seat's own is no group the ending watches: the change moves its building out.
    const watched = written.script.units.find((unit) => unit.id === 'u20');
    const own = watched !== undefined && 'group' in watched ? watched.group : undefined;
    const perSeat: ScriptDocument = {
      ...written.script,
      groups: written.script.groups.map((group) =>
        group.id === own ? { ...group, perSeat: true as const } : group,
      ),
    };
    const moved = changeKind(meta, written.editor, perSeat, 'skirmish', NAMES);
    expect(moved.parts).toEqual(['seats', 'rules', 'units']);
  });

  it('says when the old ending held no numbers any more, so the new one is the eliminate ending', () => {
    // A scenario's goods ending waiting for players writes no rule that holds its numbers.
    const waiting = scenario({ ending: { choice: 'goods' } });
    const lost = changeKind(waiting.meta, waiting.editor, playersScript(), 'skirmish', NAMES);
    expect(lost.ending).toMatchObject({ from: 'goods', to: 'eliminate', numbersLost: true });
    const deadline = setEnding(
      scenario().editor,
      scenarioScript(),
      { choice: 'timeLimit', seconds: 600, outcome: 'won' },
      endingNames(LABEL('timeLimit')),
    );
    const { meta } = scenario();
    expect(changeKind(meta, deadline.editor, deadline.script, 'skirmish', NAMES).ending.numbersLost).toBe(
      false,
    );
  });

  it('writes nothing for the kind the map has, and refuses where the ending finds no id left', () => {
    const { meta, editor } = skirmish();
    const same = skirmishScript();
    const none = changeKind(meta, editor, same, 'skirmish', NAMES);
    expect([none.meta, none.editor, none.script]).toEqual([meta, editor, same]);
    expect(none.editor).toBe(editor);
    // „Pokonanie rywali” writes a rule into a new folder, and every folder id is taken.
    const full = { ...skirmishScript(), folders: [{ id: 'f999999999' as const, rules: [] }] };
    const refused = changeKind(meta, editor, full, 'scenario', NAMES);
    expect(refused.refused).toBe('noFreeId');
    expect([refused.meta, refused.editor, refused.script]).toEqual([meta, editor, full]);
  });

  it('is one undo step of Teksty i pliki that gives back the very documents', () => {
    const { map } = openedFixture();
    const model = openMapModel(map);
    const history = createHistory();
    const { meta, editor } = model;
    const script = model.main.script;
    commitKindChange(model, history, changeKind(meta, editor, script, 'skirmish', NAMES));
    expect(model.editor.kind).toBe('skirmish');
    expect(history.nextUndo?.name.key).toBe('texts.steps.toSkirmish');
    expect(history.nextUndo?.stage).toBe('texts');
    history.undo();
    expect([model.meta, model.editor, model.main.script]).toEqual([meta, editor, script]);
    expect(model.editor).toBe(editor);
    expect(canonicalMeta(model.meta)).toStrictEqual(canonicalMeta(map.meta));
    history.redo();
    expect(model.editor.kind).toBe('skirmish');
  });
});
