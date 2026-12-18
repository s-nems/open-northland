import type { EditorDocument } from '@open-northland/editor/model';
import { playsAsMultiplayer } from '@open-northland/editor/players';
import {
  defaultMainBuildings,
  type EditedEnding,
  type Ending,
  type EndingEdit,
  type EndingNames,
  type EndingSetting,
  endsByLastStanding,
  type MainBuilding,
  mainBuildingSeats,
  readEnding,
  setEnding,
} from '@open-northland/editor/rules';
import type { FolderId } from '@open-northland/map-format';
import { z } from 'zod';
import { counted, endingEtag, endingView, verdictRules } from '../../players/index.js';
import type { Batch } from '../batch.js';
import { isLineOp, type ParsedOp } from '../envelope.js';
import type { Draft, EntityHandler, OpHandler } from '../handler.js';
import { type JsonPath, type Problem, problem, sent } from '../problems.js';
import { valuePath } from '../things.js';
import { contentIn } from '../units/value.js';
import { namesRule } from '../users.js';

export const ENDING_ID = 'ending';
const FOLDER_TYPE = 'folder';
const EDITED = 'edited';

const Count = z.number().int();
/** The editor's ending choices with their numbers; the editor itself checks their ranges. */
const Setting = z.discriminatedUnion('choice', [
  z.strictObject({ choice: z.literal('eliminate') }),
  z.strictObject({ choice: z.literal('ownRules') }),
  z.strictObject({
    choice: z.literal('goods'),
    goods: z.array(z.strictObject({ good: z.string(), amount: Count })),
  }),
  z.strictObject({ choice: z.enum(['inhabitants', 'soldiers']), amount: Count }),
  z.strictObject({ choice: z.literal('timeLimit'), seconds: Count, outcome: z.enum(['won', 'lost']) }),
  z.strictObject({
    choice: z.literal('mainBuilding'),
    buildings: z.array(z.strictObject({ seat: Count, unit: z.string() })).optional(),
  }),
]);
const Edited = z.enum(['keep', 'remove']);

/** The choices each kind of map offers, as the editor's select does: a skirmish names nobody a time
 *  limit could make the winner. */
const OFFERED: Readonly<Record<EditorDocument['kind'], readonly Ending[]>> = {
  skirmish: ['eliminate', 'goods', 'inhabitants', 'soldiers', 'mainBuilding', 'ownRules'],
  scenario: ['eliminate', 'goods', 'inhabitants', 'soldiers', 'timeLimit', 'mainBuilding', 'ownRules'],
};

/** The catalogue key of the folder name the editor gives a choice's rule, on a map of `kind`. */
function choiceKey(choice: Ending, kind: EditorDocument['kind']): string {
  const name = choice === 'eliminate' && kind === 'scenario' ? 'eliminateScenario' : choice;
  return `players.ending.choices.${name}`;
}

/** That played rules outside the ending's own folder declare a win or a loss beside an ending the
 *  editor wrote, which decides the match too; null where none does or the author's rules decide. */
export function verdictNote(draft: Pick<Draft, 'script' | 'editor'>): string | null {
  const { won, lost } = verdictRules(draft.script);
  const own = draft.editor.ending.folder;
  const ownRules = draft.script.folders.find((folder) => folder.id === own)?.rules.length ?? 0;
  const others = won + lost - ownRules;
  if (draft.editor.ending.choice === 'ownRules' || others <= 0) return null;
  return `A win (winMatch) or a loss (loseMatch) is still declared in ${counted(others, 'other played rule')} beside the ending "${draft.editor.ending.choice}", which decides the match too; the ending leaves them as they are.`;
}

/** What the result says beside the ending's sentence: what went with the last choice, what stays
 *  deciding beside the new one. */
function endingNotes(edit: EndingEdit, edited: EditedEnding | undefined, draft: Draft): string[] {
  const notes: string[] = [];
  const { folder, lines } = edit.removed;
  const unfilled = `${lines} lines of other rules that named its rules are now unfilled`;
  if (folder !== null)
    notes.push(
      `The folder ${folder} the editor wrote for the last ending was removed${lines === 0 ? '' : `; ${unfilled}`}.`,
    );
  else if (lines > 0) notes.push(`The ending dropped rules it no longer writes; ${unfilled}.`);
  else if (edited === 'keep') notes.push('The ending rules the author changed stay, as an ordinary folder.');
  if (edit.removed.rows > 0)
    notes.push(`Victory table rows that counted goods or people were removed: ${edit.removed.rows}.`);
  if (edit.moved.length > 0) {
    const moves = edit.moved.map(({ unit, from }) => `${unit} from ${from}`).join(', ');
    notes.push(`Buildings left their groups for groups of their own, which the ending watches: ${moves}.`);
  }
  const verdicts = verdictNote(draft);
  if (verdicts !== null) notes.push(verdicts);
  if (draft.editor.kind === 'skirmish' && playsAsMultiplayer(draft.meta, null))
    notes.push(
      endsByLastStanding(draft.script)
        ? "The game's last-one-standing rule decides the match: no played rule declares a win and no victory row counts goods or people."
        : "The game's last-one-standing rule is off: a played rule declares a win, or a victory row counts goods or people.",
    );
  return notes;
}

/** The setting and the author's word on changed rules a replace writes, or why it is refused. */
function settingOf(
  value: Readonly<Record<string, unknown>>,
  index: number,
  batch: Batch,
):
  | { readonly setting: EndingSetting; readonly edited: EditedEnding | undefined }
  | { readonly problems: Problem[] } {
  const path = valuePath(index);
  const { [EDITED]: writtenEdited, ...written } = value;
  const parsed = Setting.safeParse(written);
  const edited = Edited.optional().safeParse(writtenEdited);
  const problems: Problem[] = [];
  if (!edited.success)
    problems.push(
      problem(
        [...path, EDITED],
        'invalidValue',
        `got ${sent(writtenEdited)}. edited takes "keep" or "remove".`,
      ),
    );
  if (!parsed.success) {
    const choices = OFFERED.scenario.join(', ');
    const message = `got ${sent(written)}. An ending is {"choice": ...} with the numbers it takes: ${choices}; search_catalogue "ending" in "entities" gives each.`;
    problems.push(problem(path, 'invalidValue', message));
  }
  if (!parsed.success || !edited.success) return { problems };
  if (parsed.data.choice === 'mainBuilding') {
    const buildings = mainBuildingsOf(parsed.data.buildings, path, batch, problems);
    return problems.length > 0
      ? { problems }
      : { setting: { choice: 'mainBuilding', buildings }, edited: edited.data };
  }
  const setting: EndingSetting = parsed.data;
  if (setting.choice === 'goods')
    for (const [at, row] of setting.goods.entries()) {
      const good = contentIn(
        row.good,
        batch.ports.content.names.goods,
        'good',
        [...path, 'goods', at, 'good'],
        batch,
      );
      if (!good.ok) problems.push(...good.problems);
    }
  return problems.length > 0 ? { problems } : { setting, edited: edited.data };
}

/**
 * The main buildings a replace writes: those it names, each a building of the main map for a seat the
 * ending names, at most one per seat; without a list, each seat's first headquarters. Problems go into
 * `problems`.
 */
function mainBuildingsOf(
  named: readonly { readonly seat: number; readonly unit: string }[] | undefined,
  path: JsonPath,
  batch: Batch,
  problems: Problem[],
): MainBuilding[] {
  const { script } = batch.documents;
  const players = mainBuildingSeats(batch.editor.kind, script);
  if (players === null) return [];
  if (named === undefined)
    return defaultMainBuildings(script, players, batch.ports.content.checks.isHeadquarters);
  const seats = players.seats.join(', ');
  const buildings: MainBuilding[] = [];
  for (const [at, { seat, unit }] of named.entries()) {
    const row = [...path, 'buildings', at];
    const building = script.units.find((each) => each.id === unit && each.kind === 'building');
    const seen = buildings.some((each) => each.seat === seat);
    if (!players.seats.includes(seat) || seen)
      problems.push(
        problem(
          [...row, 'seat'],
          'invalidValue',
          `got ${seat}. A main building ending names each of seats ${seats} once.`,
        ),
      );
    else if (building === undefined)
      problems.push(
        problem(
          [...row, 'unit'],
          'invalidValue',
          `got ${sent(unit)}. It takes a placed building's unit id "u<n>".`,
        ),
      );
    else buildings.push({ seat, unit: building.id });
  }
  return buildings;
}

/**
 * The folder deletions of the batch that move rules into folder `into`, by op: the deletions in the order
 * they apply, over the folders its creates add and with the rules its creates and moves put in them,
 * each deleted folder's rules joining the folder before it, the first folder's the one after it.
 */
function deletionsInto(batch: Batch, into: FolderId): ParsedOp[] {
  const { script } = batch.documents;
  const order: string[] = script.folders.map((folder) => folder.id);
  const ruleFolders = new Map<string, string>();
  for (const folder of script.folders) for (const rule of folder.rules) ruleFolders.set(rule.id, folder.id);
  for (const [index, id] of batch.created) if (batch.ops[index]?.type === FOLDER_TYPE) order.push(id);
  for (const [rule, placed] of batch.placed) ruleFolders.set(rule, placed);
  for (const [rule, move] of batch.moves) {
    const moved = move.folder();
    if (moved !== undefined) ruleFolders.set(rule, moved);
  }
  const rules = new Map<string, number>();
  for (const folder of ruleFolders.values()) rules.set(folder, (rules.get(folder) ?? 0) + 1);
  const deletions = batch.ops
    .flatMap((op) => (op?.type === FOLDER_TYPE && op.op === 'delete' ? [op] : []))
    .sort((a, b) => a.index - b.index);
  const filling: ParsedOp[] = [];
  for (const op of deletions) {
    const id = batch.targets.get(op.index);
    const at = id === undefined ? -1 : order.indexOf(id);
    const joined = order[at > 0 ? at - 1 : at + 1];
    if (id === undefined || at < 0 || joined === undefined) continue;
    const held = rules.get(id) ?? 0;
    if (joined === into && held > 0) filling.push(op);
    rules.set(joined, (rules.get(joined) ?? 0) + held);
    order.splice(at, 1);
  }
  return filling;
}

/** The ops of the batch beside the ending's replace that touch the folder the editor wrote for the
 *  stored ending, which the replace rewrites: an op on the folder or one of its rules, by the ids the
 *  ops resolve to, a rule the batch creates or moves into it, a deleted folder whose rules would join
 *  it, a line the batch writes that names one of its rules. */
function endingFolderProblems(batch: Batch, at: number): Problem[] {
  const folder = batch.editor.ending.folder;
  const { script } = batch.documents;
  const held = script.folders.find((each) => each.id === folder);
  if (folder === undefined || held === undefined) return [];
  const inside = new Set<string>(held.rules.map((rule) => rule.id));
  const own = `the folder ${folder} the editor wrote for the ending, which ops[${at}] rewrites`;
  const again = 'Send the ending in a call of its own, then write the rules it leaves.';
  const problems: Problem[] = [];
  const filling = new Set(deletionsInto(batch, folder));
  for (const op of batch.ops) {
    const id = op === null ? undefined : batch.targets.get(op.index);
    if (op === null || id === undefined || op.index === at || op.op === 'create') continue;
    const onFolder = op.type === 'folder' && id === folder;
    const onRule = (op.type === 'rule' || isLineOp(op.op)) && inside.has(id);
    if (onFolder || onRule)
      problems.push(problem(['ops', op.index, 'id'], 'endingFolder', `${id} is in ${own}. ${again}`));
    else if (filling.has(op)) {
      const message = `deleting ${id} moves its rules into ${own}. ${again}`;
      problems.push(problem(['ops', op.index, 'id'], 'endingFolder', message));
    }
  }
  for (const [rule, placed] of batch.placed)
    if (placed === folder)
      problems.push(problem(['ops', at], 'endingFolder', `new rule ${rule} goes into ${own}. ${again}`));
  for (const [rule, move] of batch.moves)
    if (!inside.has(rule) && move.folder() === folder)
      problems.push(problem(['ops', move.op], 'endingFolder', `${rule} moves into ${own}. ${again}`));
  const written = new Map(batch.written);
  for (const each of batch.lineDraft.script.folders.flatMap((entry) => entry.rules))
    if (batch.storedRule(each.id)?.rule !== each) written.set(each.id, each);
  for (const [rule, lines] of written) {
    if (inside.has(rule)) continue;
    for (const named of inside)
      if (namesRule(lines, named))
        problems.push(
          problem(['ops', at], 'endingFolder', `${rule} names ${named}, a rule of ${own}. ${again}`),
        );
  }
  return problems;
}

const replace: OpHandler<'replace'> = {
  validate(op, _id, batch) {
    batch.deferred.push(() => endingFolderProblems(batch, op.index));
    const parsed = settingOf(op.value, op.index, batch);
    if ('problems' in parsed) return { ok: false, problems: parsed.problems };
    const { setting, edited } = parsed;
    const path = valuePath(op.index);
    const { editor } = batch;
    const { script } = batch.documents;
    if (!OFFERED[editor.kind].includes(setting.choice)) {
      const message = `got "${setting.choice}" on a ${editor.kind}. A ${editor.kind} offers ${OFFERED[editor.kind].join(', ')}.`;
      return { ok: false, problems: [problem([...path, 'choice'], 'endingNotOffered', message)] };
    }
    const reading = readEnding(editor, script);
    if (reading.written === 'edited' && edited === undefined) {
      const message = `The author changed the rules or victory rows the editor wrote for "${reading.choice}". Say "edited": "keep" to keep them as an ordinary folder, or "remove".`;
      return { ok: false, problems: [problem([...path, EDITED], 'endingEdited', message)] };
    }
    const names: EndingNames = {
      folder: batch.ports.words.text({ key: choiceKey(setting.choice, editor.kind), params: {} }),
      group: (seat) =>
        batch.ports.words.text({ key: 'rules.ending.fields.group', params: { seat: `player ${seat}` } }),
    };
    try {
      const tried = setEnding(editor, script, setting, names, edited);
      if (tried.refused === 'listFull' || tried.refused === 'groupsFull') {
        const list = tried.refused === 'listFull' ? 'rules' : 'groups';
        const message = `The script holds as many ${list} as the format takes; the ending finds no room.`;
        return { ok: false, problems: [problem(path, 'listFull', message)] };
      }
      if (tried.refused !== null)
        return {
          ok: false,
          problems: [problem(path, 'noFreeId', 'No folder, rule or group id is left for the ending.')],
        };
    } catch (error) {
      const message = `got ${sent(op.value)}. ${error instanceof Error ? error.message.replace(/^rules: /u, '') : String(error)}.`;
      return { ok: false, problems: [problem(path, 'invalidValue', message)] };
    }
    return {
      ok: true,
      apply(draft) {
        const edit = setEnding(draft.editor, draft.script, setting, names, edited);
        if (edit.refused !== null) throw new Error('apply_edits: no id left for the ending rule');
        const changed = edit.script !== draft.script || edit.editor !== draft.editor;
        draft.script = edit.script;
        draft.editor = edit.editor;
        for (const part of edit.parts) draft.parts.add(part);
        if (changed) draft.notes.push(...endingNotes(edit, edited, draft));
        draft.touched.push({ type: 'ending', id: ENDING_ID, change: changed ? 'replaced' : 'unchanged' });
      },
    };
  },
};

/** The main map's ending as the editor chooses it: one entity, `ending`, replaced whole. */
export const ENDING_HANDLER: EntityHandler = {
  newId: () => ({ prefix: '', taken: () => [] }),
  stored: ({ main }) => new Map(main ? [[ENDING_ID, { id: ENDING_ID }]] : []),
  missing: (id, { main }) =>
    main
      ? { code: 'unknownId', message: `got "${id}". The ending's id is "${ENDING_ID}", or leave id out.` }
      : { code: 'mainScopeOnly', message: 'Only the main map has an ending; write it with scope "main".' },
  etag: (documents) => endingEtag(documents),
  current: (documents) => JSON.stringify(endingView(documents).value),
  summary: (_id, _touches, draft) => {
    const view = endingView(draft);
    return `ending: ${view.sentence} | etag ${view.etag}`;
  },
  ops: { replace },
};
