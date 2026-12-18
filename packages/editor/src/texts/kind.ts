import type { Seat } from '@open-northland/data';
import type { FolderId, ScriptDocument } from '@open-northland/map-format';
import { commitDocumentEdit, type History } from '../history/index.js';
import { listingOfKind } from '../io/copy.js';
import type { EditableMeta, EditorDocument, MapModel, ModelPart } from '../model/index.js';
import {
  EMPTY_LOBBY,
  type MapKind,
  planOf,
  type SeatControl,
  seatControl,
  setControl,
} from '../players/control.js';
import {
  bothWays,
  DEFAULT_STANCE,
  rosterSeats,
  stanceOf,
  teamsOf,
  withStances,
} from '../players/relations.js';
import {
  type Ending,
  type EndingNames,
  type EndingReading,
  type EndingSetting,
  readEnding,
  setEnding,
} from '../rules/script/ending.js';
import type { MainBuildingRefusal } from '../rules/script/main-building.js';
import { textStep } from './edit.js';

/** A seat whose control reads otherwise once the kind changed. */
interface ControlTurn {
  readonly seat: Seat;
  readonly from: SeatControl;
  readonly to: SeatControl;
}

/** What a change of the map's kind writes, and what of it the author is told before it is made. */
export interface KindChange {
  readonly kind: MapKind;
  readonly baseMeta: EditableMeta;
  readonly meta: EditableMeta;
  readonly baseEditor: EditorDocument;
  readonly editor: EditorDocument;
  readonly base: ScriptDocument;
  readonly script: ScriptDocument;
  /** The parts of the model the change touches: {@link KIND_PARTS}, and the units where the new ending
   *  moved a building into a group of its own. */
  readonly parts: readonly ModelPart[];
  readonly controls: readonly ControlTurn[];
  /** Stances of one seat toward another that turned hostile, each direction counted. */
  readonly stances: number;
  /** Relation flags of pairs in different teams taken away. */
  readonly relationFlags: number;
  /** Rows of the victory table that go with it and that no rule takes over. */
  readonly victoryRows: number;
  /** The room's colors were locked, which goes with the lobby table. */
  readonly fixedColors: boolean;
  readonly ending: {
    readonly from: Ending;
    readonly to: Ending;
    /** The folder of the ending's rules nobody changed, which goes. */
    readonly removed: FolderId | null;
    /** The folder of the ending's rules the author changed, which stays as an ordinary folder. */
    readonly kept: FolderId | null;
    /** The new ending waits for its players, so no rule of it is written yet. */
    readonly waiting: boolean;
    /** The old ending's numbers were held by nothing written, so the new one is the eliminate ending. */
    readonly numbersLost: boolean;
  };
  /** A rule the new ending writes found no folder or rule id left: the change writes nothing. */
  readonly refused: MainBuildingRefusal | null;
}

/** The parts of the model a change of kind touches: the controls, the lobby and the stances, and the
 *  ending's rules. */
const KIND_PARTS: readonly ModelPart[] = ['seats', 'rules'];

/**
 * The setting of the new kind's ending: „Ostatni na mapie” and „Pokonanie rywali”
 * become each other and „Własne reguły” stays; a goods or people ending keeps its choice and numbers,
 * and a time limit, which a skirmish does not offer, becomes „Ostatni na mapie”. A choice whose numbers
 * nothing written holds any more becomes the eliminate ending of the new kind; „Główny budynek” keeps
 * the buildings its rules watch, or none.
 */
function endingFor(kind: MapKind, { choice, setting }: EndingReading): EndingSetting {
  if (choice === 'timeLimit' && kind === 'skirmish') return { choice: 'eliminate' };
  if (choice === 'eliminate' || choice === 'ownRules') return { choice };
  if (choice === 'mainBuilding') return setting ?? { choice, buildings: [] };
  return setting ?? { choice: 'eliminate' };
}

/** Whether `choice` writes numbers of its own: goods, people, soldiers or a time. */
const numbered = (choice: Ending): boolean =>
  choice !== 'eliminate' && choice !== 'ownRules' && choice !== 'mainBuilding';

/** `script` with every seat a person may take turned over as `kind` plays it: a skirmish's „Człowiek”
 *  to the room's choice; a scenario's lowest room's choice to „Człowiek” where no seat is a person's,
 *  and the others to the computer, each keeping its plan. */
function turnedControls(script: ScriptDocument, kind: MapKind): ScriptDocument {
  const reads = script.seats.map((entry) => ({ seat: entry.seat, control: seatControl(script, entry) }));
  let next = script;
  if (kind === 'skirmish') {
    for (const { seat, control } of reads) {
      if (control === 'human') next = setControl(next, kind, seat, 'room').script;
    }
    return next.lobby === undefined ? { ...next, lobby: EMPTY_LOBBY } : next;
  }
  let person = reads.some(({ control }) => control === 'human');
  for (const { seat, control } of reads) {
    if (control !== 'room') continue;
    const to = !person ? 'human' : planOf(next, seat) === undefined ? 'computer' : 'mapAi';
    next = setControl(next, kind, seat, to).script;
    person = true;
  }
  return next;
}

/** `script` hostile between every two seats of different teams both ways, as the teams give the stances,
 *  and on a skirmish without the relation flags of those pairs; with the stances and flags it changed. */
function teamStances(script: ScriptDocument, kind: MapKind) {
  const teams = teamsOf(script);
  const together = (a: Seat, b: Seat): boolean => teams.some((team) => team.includes(a) && team.includes(b));
  const seats = rosterSeats(script);
  const apart = seats.flatMap((a) =>
    seats.filter((b) => b > a && !together(a, b)).map((b) => [a, b] as const),
  );
  let next = withStances(
    script,
    apart.flatMap(([a, b]) => bothWays(a, b, DEFAULT_STANCE)),
  );
  const stances = apart.reduce(
    (count, [a, b]) =>
      count +
      [stanceOf(script, a, b), stanceOf(script, b, a)].filter((stance) => stance !== DEFAULT_STANCE).length,
    0,
  );
  const kept = next.relationFlags.filter((flag) => kind === 'scenario' || together(flag.a, flag.b));
  const relationFlags = next.relationFlags.length - kept.length;
  if (relationFlags > 0) next = { ...next, relationFlags: kept };
  return { script: next, stances, relationFlags };
}

/** `script` without the lobby table and with an empty victory table, which a scenario does not read. */
function withoutLobby(script: ScriptDocument): ScriptDocument {
  const { lobby: _, ...rest } = script;
  return { ...rest, victory: [] };
}

/**
 * The map turned into a map of `kind` (the table of what each direction writes):
 * its lists, the lobby table (a skirmish's is written; a scenario loses it with the victory rows and the
 * locked colors), the controls of the seats a person may take, the stances the teams give, and the
 * ending of the new kind through `setEnding`, named as `names` gives its choice. What the editor wrote for
 * the ending and nobody changed is rewritten or goes; ending rules the author changed stay as ordinary
 * rules. „Komputer”, „AI mapy” and „Zamknięte”, the terrain, objects, units, teams, other rules, texts,
 * pages and files stay. The same documents for the kind the map has, or where the ending's rule finds no
 * id left.
 */
export function changeKind(
  meta: EditableMeta,
  editor: EditorDocument,
  script: ScriptDocument,
  kind: MapKind,
  names: (choice: Ending) => EndingNames,
): KindChange {
  const before = new Map(script.seats.map((entry) => [entry.seat, seatControl(script, entry)]));
  const unchanged: KindChange = {
    kind,
    baseMeta: meta,
    meta,
    baseEditor: editor,
    editor,
    base: script,
    script,
    parts: KIND_PARTS,
    controls: [],
    stances: 0,
    relationFlags: 0,
    victoryRows: 0,
    fixedColors: false,
    ending: {
      from: editor.ending.choice,
      to: editor.ending.choice,
      removed: null,
      kept: null,
      waiting: false,
      numbersLost: false,
    },
    refused: null,
  };
  if (editor.kind === kind) return unchanged;
  const turned = teamStances(turnedControls(script, kind), kind);
  const kinded: EditorDocument = { ...editor, kind };
  const reading = readEnding(kinded, turned.script);
  const setting = endingFor(kind, reading);
  const ending = setEnding(kinded, turned.script, setting, names(setting.choice), 'keep');
  if (ending.refused !== null) return { ...unchanged, refused: ending.refused };
  const victoryRows = kind === 'scenario' ? ending.script.victory.length : 0;
  const next = kind === 'scenario' ? withoutLobby(ending.script) : ending.script;
  const folder = editor.ending.folder;
  const kept =
    reading.written === 'edited' && folder !== undefined && next.folders.some((one) => one.id === folder)
      ? folder
      : null;
  return {
    ...unchanged,
    meta: { ...meta, listing: listingOfKind(meta.listing, kind) },
    editor: ending.editor,
    script: next,
    parts: [...new Set([...KIND_PARTS, ...ending.parts])],
    controls: next.seats.flatMap((entry) => {
      const from = before.get(entry.seat);
      const to = seatControl(next, entry);
      return from === undefined || from === to ? [] : [{ seat: entry.seat, from, to }];
    }),
    stances: turned.stances,
    relationFlags: turned.relationFlags,
    victoryRows,
    fixedColors: kind === 'scenario' && script.lobby?.fixedColors === true,
    ending: {
      from: editor.ending.choice,
      to: ending.editor.ending.choice,
      removed: ending.removed.folder,
      kept,
      waiting: ending.waiting,
      numbersLost:
        numbered(reading.choice) &&
        !(reading.choice === 'timeLimit' && kind === 'skirmish') &&
        reading.setting === null,
    },
  };
}

/** Puts the documents of `change` in place as one undo step of Teksty i pliki, „zmiana rodzaju mapy”;
 *  refuses a change made from other documents than those in place. */
export function commitKindChange(model: MapModel, history: History, change: KindChange): void {
  commitDocumentEdit(model, history, {
    stage: 'texts',
    subMap: null,
    step: textStep(change.kind === 'skirmish' ? 'toSkirmish' : 'toScenario'),
    swaps: [
      { document: 'script', subMap: null, base: change.base, next: change.script, parts: change.parts },
      { document: 'meta', base: change.baseMeta, next: change.meta, parts: change.parts },
      { document: 'editor', base: change.baseEditor, next: change.editor, parts: change.parts },
    ],
  });
}
