import type { SubMapId } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import {
  type EditableMeta,
  type EditorDocument,
  type MapModel,
  type ScopeDocuments,
  scopeOf,
} from '@open-northland/editor/model';
import { roomOffers, seatControl } from '@open-northland/editor/players';
import type { FolderId, ScriptDocument } from '@open-northland/map-format';
import { type StepStates, stepStands } from './steps.js';

export type EditKind = 'changed' | 'added' | 'deleted';

/** A rule, folder, thing, text or page of a scope that changed since the layer's last call on it, or a
 *  part of its players: `seat 1`, `seat 1 control`, `seat 1 plan`, `stance 1->0`, `start papers`, `module deathDrops`,
 *  and on the main map `ending` and `module mode`. */
export interface PlayerEdit {
  readonly id: string;
  readonly kind: EditKind;
}

/** The map open in the editor with its undo history. */
export interface OpenMap {
  readonly model: MapModel;
  readonly history: History;
}

/** An undo step the layer recorded, with the note that names it. */
export interface LayerStep {
  readonly states: StepStates;
  readonly note: string;
}

/** What a call learns as it starts. */
export interface CallStart {
  /** Another map is open than at the layer's last call. */
  readonly mapChanged: boolean;
  /** Empty on the first call on a scope. */
  readonly playerEdits: readonly PlayerEdit[];
  /** The notes of the layer's newest steps the player undid since the layer's last call, newest first. */
  readonly undone: readonly string[];
  /** The map's rev as the call starts. */
  readonly rev: number;
}

/** A value a tool keeps for the open map, made by `make` on first use. */
export interface MapMemory<Value> {
  readonly make: () => Value;
}

/**
 * What the layer remembers between calls of one host: the open map, its rev, the layer's own undo steps
 * and, per scope, every rule, folder, thing, text and page as it last saw or wrote it. Documents
 * replace only the objects an edit changes, so a different object under an id is an edit.
 */
export interface AgentSession {
  /** Starts a call on `scope` of `map`: the player's edits since the last call on it. */
  begin(map: OpenMap, scope: SubMapId | null): CallStart;
  /** Takes the layer's own edit of `scope`, made from `before`, as seen, with the undo step it recorded
   *  (null for none); edits of others since `begin` stay to be reported. */
  wrote(map: OpenMap, scope: SubMapId | null, before: SeenDocuments, step: LayerStep | null): void;
  /**
   * The map's rev. It rises by one each time an answer finds any document of the map changed since
   * the answer before, by the layer or the player, and stays while the map is as it was then, as after
   * an undo and its redo. It never falls.
   */
  rev(map: OpenMap): number;
  /** What `memory` keeps for the open map; dropped when another map opens. */
  kept<Value>(memory: MapMemory<Value>): Value;
}

/** The most undo steps of its own the layer remembers to tell an undo of. An agent design value: the
 *  player undoes the newest steps. */
export const MAX_REMEMBERED_STEPS = 16;

/** A scope's rules, things, units, texts and pages by id as the layer saw them, and its folders' order. A
 *  folder object changes with every rule in it, so a folder is held by its label. */
interface Seen {
  readonly things: Map<string, unknown>;
  readonly folders: readonly FolderId[];
}

const NO_LABEL = '';

/** A scope's documents with the map-wide ones its players' parts read: the ending and the mode. */
export type SeenDocuments = ScopeDocuments & {
  readonly editor: EditorDocument;
  readonly meta: EditableMeta;
};

/** The documents of `scope` as `model` holds them now. */
const seenDocuments = (model: MapModel, scope: SubMapId | null): SeenDocuments => ({
  ...scopeOf(model, scope),
  editor: model.editor,
  meta: model.meta,
});

/** The players' parts of a scope by key: seats, plans, stances, the start's lists and modules, and on
 *  the main map the ending (its choice and the victory table, as one text) and the mode. */
function playerParts(
  { script, editor, meta }: SeenDocuments,
  main: boolean,
  things: Map<string, unknown>,
): void {
  for (const entry of script.seats) {
    things.set(`seat ${entry.seat}`, entry);
    // The lobby decides who plays a seat beside its entry; a seat's plan ops depend on it.
    things.set(
      `seat ${entry.seat} control`,
      `${seatControl(script, entry)} ${JSON.stringify(roomOffers(script, entry))}`,
    );
  }
  for (const plan of script.computer) things.set(`seat ${plan.seat} plan`, plan);
  for (const row of script.relations) things.set(`stance ${row.from}->${row.to}`, row.stance);
  for (const [list, rows] of Object.entries(script.start)) things.set(`start ${list}`, rows);
  for (const [name, module] of Object.entries(script.modules)) things.set(`module ${name}`, module);
  if (!main) return;
  things.set('ending', JSON.stringify({ ending: editor.ending, victory: script.victory }));
  if (meta.listing.mode !== undefined) things.set('module mode', meta.listing.mode);
}

function seenOf(documents: SeenDocuments, main: boolean): Seen {
  const { script, texts, briefing } = documents;
  const things = new Map<string, unknown>();
  for (const folder of script.folders) {
    things.set(folder.id, folder.label ?? NO_LABEL);
    for (const rule of folder.rules) things.set(rule.id, rule);
  }
  for (const list of [
    script.places,
    script.groups,
    script.units,
    script.signals,
    script.tributes,
    briefing.pages,
  ]) {
    for (const thing of list) things.set(thing.id, thing);
  }
  for (const [id, text] of Object.entries(texts.texts)) things.set(id, text);
  playerParts(documents, main, things);
  return { things, folders: folderOrder(script) };
}

const folderOrder = (script: ScriptDocument): FolderId[] => script.folders.map((folder) => folder.id);

/** What tells the map's states apart: the map, the history's state, which an undo and its redo give
 *  back, and every document object, which an edit outside the history replaces. A terrain changes in
 *  place, by strokes the history records. */
function stateOf({ model, history }: OpenMap): readonly object[] {
  const scopes = [model.main, ...model.subMaps.values()];
  return [
    model,
    history.state,
    model.meta,
    model.editor,
    ...scopes.flatMap((scope) => [scope.script, scope.texts, scope.briefing, scope.terrain]),
  ];
}

const sameState = (a: readonly object[], b: readonly object[]): boolean =>
  a.length === b.length && a.every((each, at) => each === b[at]);

function editsBetween(
  before: ReadonlyMap<string, unknown>,
  after: ReadonlyMap<string, unknown>,
): PlayerEdit[] {
  const edits: PlayerEdit[] = [];
  for (const [id, thing] of after) {
    if (!before.has(id)) edits.push({ id, kind: 'added' });
    else if (before.get(id) !== thing) edits.push({ id, kind: 'changed' });
  }
  for (const id of before.keys()) if (!after.has(id)) edits.push({ id, kind: 'deleted' });
  return edits;
}

/** The folders both orders hold whose folder before them, among those both hold, differs: the ones a
 *  move took away from their neighbours. A folder added or deleted moves none. */
function movedFolders(before: readonly FolderId[], after: readonly FolderId[]): FolderId[] {
  const kept = new Set(before.filter((id) => after.includes(id)));
  const previous = (order: readonly FolderId[]): Map<FolderId, FolderId | null> => {
    const common = order.filter((id) => kept.has(id));
    return new Map(common.map((id, at) => [id, common[at - 1] ?? null]));
  };
  const was = previous(before);
  return [...previous(after)].filter(([id, prior]) => was.get(id) !== prior).map(([id]) => id);
}

/** The folder order `held` with the layer's own write from `before` to `after` in it: each folder it
 *  added after the folder before it there, the ones it deleted gone; the order of the rest stays. */
function withLayerFolders(
  held: readonly FolderId[],
  before: readonly FolderId[],
  after: readonly FolderId[],
): FolderId[] {
  const order = held.filter((id) => after.includes(id) || !before.includes(id));
  after.forEach((id, at) => {
    if (before.includes(id)) return;
    const prior = after[at - 1];
    order.splice(prior === undefined ? 0 : order.indexOf(prior) + 1, 0, id);
  });
  return order;
}

/** What a layer step changed in its scope as the layer saw it, so an undo of it can be told from a
 *  player's edit: each thing it wrote with its value before (`undefined` for one it added), and its
 *  scope's folder order on either side. */
interface StepWrite {
  readonly scope: SubMapId | null;
  readonly before: ReadonlyMap<string, unknown>;
  readonly folders: { readonly before: readonly FolderId[]; readonly after: readonly FolderId[] };
}

interface HeldStep {
  readonly step: LayerStep;
  readonly write: StepWrite;
}

/** `held` as it stood before the layer's step `write`: what an undo of the step gives back. */
function rewound(held: Seen, write: StepWrite): Seen {
  const things = new Map(held.things);
  for (const [id, value] of write.before) {
    if (value === undefined) things.delete(id);
    else things.set(id, value);
  }
  const { before, after } = write.folders;
  return { things, folders: withLayerFolders(held.folders, after, before) };
}

export function createAgentSession(): AgentSession {
  let open: { readonly model: MapModel; readonly map: string } | null = null;
  const seen = new Map<SubMapId | null, Seen>();
  const memories = new Map<MapMemory<unknown>, unknown>();
  /** The layer's steps on the open map, oldest first. */
  const steps: HeldStep[] = [];
  let rev = 0;
  let observed: readonly object[] | null = null;

  const revOf = (map: OpenMap): number => {
    const state = stateOf(map);
    if (observed !== null && !sameState(observed, state)) rev += 1;
    observed = state;
    return rev;
  };

  /** The notes of the newest steps of the layer the player undid, newest first, forgotten once told;
   *  what each held of its scope is rewound, so the undo itself is no player edit. An older step counts
   *  only below an undone one: the player undoes the newest first. */
  const undoneSteps = (history: History): string[] => {
    const notes: string[] = [];
    while (steps.length > 0) {
      const newest = steps.at(-1);
      if (newest === undefined || stepStands(history, newest.step.states) !== false) break;
      notes.push(newest.step.note);
      const held = seen.get(newest.write.scope);
      if (held !== undefined) seen.set(newest.write.scope, rewound(held, newest.write));
      steps.pop();
    }
    return notes;
  };

  return {
    begin(map, scope) {
      const { model } = map;
      const name = model.meta.header.map;
      const mapChanged = open !== null && (open.model !== model || open.map !== name);
      if (open === null || mapChanged) {
        seen.clear();
        memories.clear();
        steps.length = 0;
        open = { model, map: name };
      }
      const undone = undoneSteps(map.history);
      const now = seenOf(seenDocuments(model, scope), scope === null);
      const before = seen.get(scope);
      seen.set(scope, now);
      const start = { mapChanged, rev: revOf(map), undone };
      if (before === undefined) return { ...start, playerEdits: [] };
      const edits = editsBetween(before.things, now.things);
      const noted = new Set(edits.map((edit) => edit.id));
      for (const id of movedFolders(before.folders, now.folders)) {
        if (!noted.has(id)) edits.push({ id, kind: 'changed' });
      }
      return { ...start, playerEdits: edits };
    },
    wrote({ model }, scope, before, step) {
      if (open?.model !== model) return;
      const was = seenOf(before, scope === null);
      const after = seenOf(seenDocuments(model, scope), scope === null);
      const written = editsBetween(was.things, after.things);
      if (step !== null) {
        const prior = new Map(written.map(({ id }) => [id, was.things.get(id)]));
        const folders = { before: was.folders, after: after.folders };
        steps.push({ step, write: { scope, before: prior, folders } });
        if (steps.length > MAX_REMEMBERED_STEPS) steps.shift();
      }
      const held = seen.get(scope);
      if (held === undefined) return;
      for (const { id, kind } of written) {
        if (kind === 'deleted' || !after.things.has(id)) held.things.delete(id);
        else held.things.set(id, after.things.get(id));
      }
      seen.set(scope, {
        things: held.things,
        folders: withLayerFolders(held.folders, was.folders, after.folders),
      });
    },
    rev: revOf,
    kept<Value>(memory: MapMemory<Value>): Value {
      if (!memories.has(memory)) memories.set(memory, memory.make());
      // Each memory's value was made by its own `make`.
      return memories.get(memory) as Value;
    },
  };
}
