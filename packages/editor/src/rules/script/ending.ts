import {
  Amount,
  type Folder,
  type FolderId,
  GOAL_FIELDS,
  GoalLine,
  MAX_LIST_ENTRIES,
  type MetaDocument,
  RESULT_FIELDS,
  ResultLine,
  type Rule,
  type RuleId,
  type ScriptDocument,
  type Seat,
  type TypedGoal,
  type TypedResult,
} from '@open-northland/data/map-format';
import type { History } from '../../history/index.js';
import type { MapModel, ModelPart } from '../../model/index.js';
import { deleteFolder } from './delete.js';
import { HEAP_BYTES_PER_TEXT_CHAR, heldBytes, ruleStep, type ScriptEdit, textChars } from './edit.js';
import { endingRows, endsMatch, rowsSetting, withGoals, withRows } from './goal-rows.js';
import { nextId } from './ids.js';
import { sameLine } from './references.js';
import { inserted, ruleIds, storedLabel } from './rules.js';

/** A choice of „Jak kończy się gra” (FORMAT.md "Meta document"). */
export type Ending = MetaDocument['ending']['choice'];

/** A choice with the numbers it takes (RULES.md "How the match ends"); `amount` counts from 1. */
export type EndingSetting =
  | { readonly choice: 'eliminate' }
  | { readonly choice: 'ownRules' }
  | { readonly choice: 'goods'; readonly good: string; readonly amount: number }
  | { readonly choice: 'inhabitants' | 'soldiers'; readonly amount: number }
  | { readonly choice: 'timeLimit'; readonly seconds: number; readonly outcome: 'won' | 'lost' };

/** What the map holds of its ending. */
export interface EndingReading {
  readonly choice: Ending;
  /** The choice with the numbers its written rule or goal table row holds; null where nothing written
   *  holds them. */
  readonly setting: EndingSetting | null;
  /**
   * What the editor wrote for the choice. `none`: nothing, where the choice writes something.
   * `current`: what it would write now. `outdated`: what it wrote for other players than the map has
   * now. `edited`: rules the author changed since, or rules a skirmish's choice never writes.
   */
  readonly written: 'none' | 'current' | 'outdated' | 'edited';
  /** The choice writes a rule and waits for the players it names. */
  readonly waiting: boolean;
}

/** A change of the ending: the main map's script and the meta document. */
export type EndingEdit = ScriptEdit & {
  readonly baseMeta: MetaDocument;
  readonly meta: MetaDocument;
  /** The folder whose rules the edit took out with the last choice, for the toast with „Cofnij”. */
  readonly removed: FolderId | null;
  /** The choice waits for players, so the edit wrote no rule for it. */
  readonly waiting: boolean;
};

/** What the author decides about ending rules they changed: they stay as an ordinary folder, or go. */
export type EditedEnding = 'keep' | 'remove';

/** Editor design value (UI.md "How the match ends"): a choice that names players writes nothing
 *  while fewer seats are in use. */
const MIN_PLAYERS = 2;

/** The seats a scenario's ending rule names: the human player who wins or loses, and the rivals it
 *  must see out. */
interface Players {
  readonly human: Seat;
  readonly rivals: readonly Seat[];
}

/** The lowest human seat, and every other seat in use that can die; null while the map lacks a human
 *  seat or has fewer than two seats in use. */
function playersOf(script: ScriptDocument): Players | null {
  const inUse = script.seats.filter((row) => row.type !== 'none');
  const human = inUse.find((row) => row.type === 'human');
  if (human === undefined || inUse.length < MIN_PLAYERS) return null;
  const rivals = inUse.filter((row) => row !== human && row.neverDies !== true).map((row) => row.seat);
  return { human: human.seat, rivals };
}

/** A choice that writes a rule on a scenario. */
type RuleSetting = Exclude<EndingSetting, { readonly choice: 'ownRules' }>;

const writesRule = (setting: EndingSetting): setting is RuleSetting => setting.choice !== 'ownRules';

/** Whether a scenario's choice waits for its players: a winner, and for „Pokonanie rywali” a rival. */
function waits(choice: Ending, players: Players | null): boolean {
  if (choice === 'ownRules') return false;
  return players === null || (choice === 'eliminate' && players.rivals.length === 0);
}

/** The one rule a scenario's choice writes, on at start: its conditions hold, then the human player
 *  wins, or loses and every rule stops at a deadline. */
function endingRule(id: RuleId, setting: RuleSetting, { human, rivals }: Players): Rule {
  const rule = (conditions: TypedGoal[], actions: TypedResult[]): Rule => ({
    id,
    active: true,
    visible: false,
    require: 'all',
    conditions,
    actions,
  });
  const wins: TypedResult[] = [{ op: 'MissionWon', player: human }];
  switch (setting.choice) {
    case 'eliminate':
      return rule(
        rivals.map((player) => ({ op: 'PlayerDied', player })),
        wins,
      );
    case 'goods':
      return rule([{ op: 'GoodsGlobal', player: human, good: setting.good, amount: setting.amount }], wins);
    case 'inhabitants':
      return rule([{ op: 'Population', player: human, amount: setting.amount }], wins);
    case 'soldiers':
      return rule([{ op: 'NumberOfSoldiers', player: human, amount: setting.amount }], wins);
    case 'timeLimit':
      return rule(
        [{ op: 'TimeGone', seconds: setting.seconds }],
        setting.outcome === 'won' ? wins : [{ op: 'MissionFailed', player: human }, { op: 'DisableAll' }],
      );
  }
}

/** The setting and players a rule holds where the writer puts them for `choice`; null where they are
 *  not there. */
function writtenFor(rule: Rule, choice: Ending): { setting: RuleSetting; players: Players } | null {
  const [first] = rule.conditions;
  const [action] = rule.actions;
  const human = action?.op === 'MissionWon' || action?.op === 'MissionFailed' ? action.player : null;
  if (typeof human !== 'number') return null;
  const alone = (setting: RuleSetting) => ({ setting, players: { human, rivals: [] } });
  switch (choice) {
    case 'eliminate': {
      const rivals = rule.conditions.map((line) => (line.op === 'PlayerDied' ? line.player : null));
      const seats = rivals.filter((seat) => typeof seat === 'number');
      return seats.length === rivals.length
        ? { setting: { choice }, players: { human, rivals: seats } }
        : null;
    }
    case 'goods':
      if (first?.op !== 'GoodsGlobal' || first.good === null || first.amount === null) return null;
      return alone({ choice, good: first.good, amount: first.amount });
    case 'inhabitants':
      if (first?.op !== 'Population' || first.amount === null) return null;
      return alone({ choice, amount: first.amount });
    case 'soldiers':
      if (first?.op !== 'NumberOfSoldiers' || first.amount === null) return null;
      return alone({ choice, amount: first.amount });
    case 'timeLimit':
      if (first?.op !== 'TimeGone' || first.seconds === null) return null;
      return alone({ choice, seconds: first.seconds, outcome: action?.op === 'MissionWon' ? 'won' : 'lost' });
    case 'ownRules':
      return null;
  }
}

/** Whether `rule` is `written` in everything the game reads; names do not count. */
function sameRule(written: Rule, rule: Rule): boolean {
  const { conditions, actions } = rule;
  return (
    written.active === rule.active &&
    written.visible === rule.visible &&
    written.require === rule.require &&
    rule.goalText === undefined &&
    rule.repeat === undefined &&
    rule.skip === undefined &&
    rule.unparsed === undefined &&
    written.conditions.length === conditions.length &&
    written.conditions.every((line, at) => {
      const other = conditions[at];
      return line.op !== 'raw' && other !== undefined && sameLine(line, other, GOAL_FIELDS[line.op]);
    }) &&
    written.actions.length === actions.length &&
    written.actions.every((line, at) => {
      const other = actions[at];
      return line.op !== 'raw' && other !== undefined && sameLine(line, other, RESULT_FIELDS[line.op]);
    })
  );
}

/** The folder the meta document names as the ending's, when the script holds it. */
function endingFolder(meta: MetaDocument, script: ScriptDocument): Folder | undefined {
  const { folder } = meta.ending;
  return folder === undefined ? undefined : script.folders.find((one) => one.id === folder);
}

/** How the main map's ending stands: the choice, its numbers, and what the editor wrote for it. */
export function readEnding(meta: MetaDocument, script: ScriptDocument): EndingReading {
  const { choice } = meta.ending;
  const folder = endingFolder(meta, script);
  if (meta.kind === 'skirmish') {
    const rows = (script.goals ?? []).filter(endsMatch);
    const setting = rowsSetting(rows, choice);
    const edited = folder !== undefined || (setting === null && rows.length > 0);
    return {
      choice,
      setting,
      written: edited ? 'edited' : setting === null ? 'none' : 'current',
      waiting: false,
    };
  }
  const players = playersOf(script);
  const waiting = waits(choice, players);
  const edited = { choice, setting: null, written: 'edited', waiting } as const;
  if (choice === 'ownRules')
    return folder === undefined ? { choice, setting: { choice }, written: 'current', waiting } : edited;
  if (folder === undefined)
    return { choice, setting: choice === 'eliminate' ? { choice } : null, written: 'none', waiting };
  const [rule, ...others] = folder.rules;
  const read = rule === undefined || others.length > 0 ? null : writtenFor(rule, choice);
  if (
    rule === undefined ||
    read === null ||
    !sameRule(endingRule(rule.id, read.setting, read.players), rule)
  ) {
    return edited;
  }
  const current = players !== null && sameRule(endingRule(rule.id, read.setting, players), rule);
  return { choice, setting: read.setting, written: current ? 'current' : 'outdated', waiting };
}

/** Refuses a setting whose numbers or names no rule or goal table row could hold. */
function checkedSetting(setting: EndingSetting): void {
  if ('amount' in setting && !Amount.safeParse(setting.amount).success) {
    throw new RangeError(`rules: an ending counts from 1, not ${setting.amount}`);
  }
  if (!writesRule(setting)) return;
  const { conditions, actions } = endingRule('r1', setting, { human: 0, rivals: [] });
  const valid =
    conditions.every((line) => GoalLine.safeParse(line).success) &&
    actions.every((line) => ResultLine.safeParse(line).success);
  if (!valid) throw new RangeError(`rules: the format refuses the ending ${JSON.stringify(setting)}`);
}

/**
 * The main map's ending set to `setting` (RULES.md "How the match ends"). A scenario's choice writes
 * one rule, on at start, into a folder of its own named `label` at the end of the rules, or nothing
 * while it waits for players or for „Własne reguły”; a skirmish's choice writes the goal table's
 * goods or people row, or no such row. Rules the editor wrote and nobody changed are rewritten in
 * place, keeping their folder's and their own id, or go when the new choice writes none; rules the
 * author changed stay or go as `edited` says, which a caller must give when {@link readEnding} reads
 * `edited` with a folder. The lines of other rules that name a rule that goes are emptied.
 */
export function setEnding(
  meta: MetaDocument,
  script: ScriptDocument,
  setting: EndingSetting,
  label: string,
  edited?: EditedEnding,
): EndingEdit {
  checkedSetting(setting);
  const reading = readEnding(meta, script);
  const folder = endingFolder(meta, script);
  if (folder !== undefined && reading.written === 'edited' && edited === undefined) {
    throw new Error('rules: the author changed the ending rules; say whether they stay');
  }
  const skirmish = meta.kind === 'skirmish';
  const players = playersOf(script);
  const waiting = !skirmish && waits(setting.choice, players);
  const untouched = folder !== undefined && reading.written !== 'edited';
  const removes = folder !== undefined && (untouched || edited === 'remove');
  let next = script;
  let written: FolderId | undefined;
  let removed: FolderId | null = null;
  if (!skirmish && writesRule(setting) && !waiting && players !== null) {
    const same = setting.choice === meta.ending.choice;
    const [old] = folder?.rules ?? [];
    if (untouched && folder !== undefined && old !== undefined) {
      // A rewrite keeps the ids other rules name, and the names while the choice stays.
      const rule = named(endingRule(old.id, setting, players), same ? old.label : undefined);
      if (!same || !sameRule(rule, old)) {
        const kept = named<Folder>(
          { id: folder.id, rules: [rule] },
          same ? folder.label : storedLabel(label),
        );
        next = { ...script, folders: script.folders.map((one) => (one === folder ? kept : one)) };
      }
      written = folder.id;
    } else {
      // The new ids follow the ones in place, so none of the rules that go hands its id on.
      written = nextId(
        'f',
        script.folders.map((one) => one.id),
      );
      const rule = endingRule(nextId('r', ruleIds(script)), setting, players);
      if (removes) {
        next = deleteFolder(next, folder.id);
        removed = folder.id;
      }
      const added = named<Folder>({ id: written, rules: [rule] }, storedLabel(label));
      next = { ...next, folders: inserted(next.folders, next.folders.length, added, MAX_LIST_ENTRIES) };
    }
  } else if (removes) {
    next = deleteFolder(next, folder.id);
    removed = folder.id;
  }
  const parts: ModelPart[] = next === script ? [] : ['rules'];
  if (skirmish) {
    const goals = next.goals ?? [];
    const rows = withRows(goals, endingRows(setting));
    if (rows !== goals) {
      next = withGoals(next, rows);
      parts.push('seats');
    }
  }
  const ending =
    written === undefined ? { choice: setting.choice } : { choice: setting.choice, folder: written };
  const sameEnding = meta.ending.choice === ending.choice && meta.ending.folder === ending.folder;
  return {
    base: script,
    script: next,
    baseMeta: meta,
    meta: sameEnding ? meta : { ...meta, ending },
    step: ruleStep('ending'),
    parts,
    removed,
    waiting,
  };
}

/** `item` named `label`, or unnamed for undefined. */
function named<Item extends { readonly label?: string | undefined }>(
  item: Item,
  label: string | undefined,
): Item {
  const { label: _, ...unnamed } = item;
  // Only the optional name changed.
  return (label === undefined ? unnamed : { ...unnamed, label }) as Item;
}

/** The parts of the model a change of the meta document's ending touches. */
const META_PARTS = ['rules'] as const;

/**
 * Puts the script and the meta document of `edit` in place and records them as one undo step of the
 * rules stage. Refuses an edit made from another script or meta document than the ones in place. An
 * edit that changed nothing records none.
 */
export function commitEndingEdit(model: MapModel, history: History, edit: EndingEdit): void {
  const { base, script, baseMeta, meta, step, parts } = edit;
  if (base !== model.main.script || baseMeta !== model.meta) {
    throw new Error('rules: the ending was set on another map than the one in place');
  }
  if (script === base && meta === baseMeta) return;
  const put = (nextScript: ScriptDocument, nextMeta: MetaDocument) => {
    if (nextMeta !== model.meta) model.setMeta(nextMeta, META_PARTS);
    if (nextScript !== model.main.script) model.setDocument(null, 'script', nextScript, parts);
  };
  put(script, meta);
  const metaChars = Math.max(textChars(baseMeta.ending), textChars(meta.ending));
  history.record({
    stage: 'rules',
    subMap: null,
    name: step,
    bytes: heldBytes(base, script) + metaChars * HEAP_BYTES_PER_TEXT_CHAR,
    apply: () => put(script, meta),
    revert: () => put(base, baseMeta),
  });
}
