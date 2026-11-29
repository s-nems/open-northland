import { MAP_GOAL_GOODS_MAX } from '@open-northland/data';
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
import { freeId, type IdRefusal, type ModelPart } from '../../model/index.js';
import { deleteFolder } from './delete.js';
import { type MetaScriptEdit, ruleStep } from './edit.js';
import { endingRows, endsMatch, rowsSetting, withGoals, withRows } from './goal-rows.js';
import { sameLine } from './references.js';
import { inserted, ruleIds, storedLabel } from './rules.js';

/** A choice of „Jak kończy się gra” (MAP-FORMAT.md "Meta document"). */
export type Ending = MetaDocument['ending']['choice'];

/** A good a goods ending counts, and how many of it; `amount` counts from 1. */
export interface EndingGood {
  readonly good: string;
  readonly amount: number;
}

/** A choice with the numbers it takes; `amount` counts from 1. A goods ending is won once every good it
 *  lists is gathered. */
export type EndingSetting =
  | { readonly choice: 'eliminate' }
  | { readonly choice: 'ownRules' }
  | { readonly choice: 'goods'; readonly goods: readonly EndingGood[] }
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
   * `current`: what it would write now. `outdated`: what it wrote for the other kind of map, or for
   * players the map no longer has while it lacks the players the choice names. `edited`: ending rules
   * that are not what the editor writes for the seats the map has now, or goal table rows that count
   * goods or people, that the choice does not write: the author's to keep or drop.
   */
  readonly written: 'none' | 'current' | 'outdated' | 'edited';
  /** The choice writes a rule and waits for the players it names. */
  readonly waiting: boolean;
}

/** A change of the ending: the main map's script and the meta document. */
export type EndingEdit = MetaScriptEdit & {
  /** What the edit took out with the last choice, for the toast with „Cofnij”: the folder of its
   *  rules, and how many goal table rows that count goods or people it wrote no row for. */
  readonly removed: { readonly folder: FolderId | null; readonly rows: number };
  /** The choice waits for players, so the edit wrote no rule for it. */
  readonly waiting: boolean;
  /** The rule a choice writes found no folder or rule id left, so the edit changed nothing. */
  readonly refused: IdRefusal | null;
};

/** What the author decides about ending rules or goal table rows they changed: they stay, the rules
 *  as an ordinary folder, or go. */
export type EditedEnding = 'keep' | 'remove';

/** Editor design value: a choice that names players writes nothing
 *  while fewer seats are in use. */
const MIN_PLAYERS = 2;

/** The seats a scenario's ending rule names: the human player who wins or loses, and the rivals it
 *  must see out; the seats allied with the human player at the start need not go. */
export interface EndingSeats {
  readonly human: Seat;
  readonly rivals: readonly Seat[];
  readonly allies: readonly Seat[];
}

/**
 * The lowest human seat, and every other seat in use that can die, other human seats among them: a
 * rival, or an ally where both seats start friendly toward each other. Null while the map lacks a
 * human seat or has fewer than two seats in use.
 */
export function endingSeats(script: ScriptDocument): EndingSeats | null {
  const inUse = script.seats.filter((row) => row.type !== 'none');
  const human = inUse.find((row) => row.type === 'human');
  if (human === undefined || inUse.length < MIN_PLAYERS) return null;
  const friendly = (from: Seat, to: Seat): boolean =>
    script.relations.some((row) => row.from === from && row.to === to && row.stance === 'friend');
  const others = inUse.filter((row) => row !== human && row.neverDies !== true).map((row) => row.seat);
  const allied = (seat: Seat): boolean => friendly(human.seat, seat) && friendly(seat, human.seat);
  return {
    human: human.seat,
    rivals: others.filter((seat) => !allied(seat)),
    allies: others.filter(allied),
  };
}

/** A choice that writes a rule on a scenario. */
type RuleSetting = Exclude<EndingSetting, { readonly choice: 'ownRules' }>;

const writesRule = (setting: EndingSetting): setting is RuleSetting => setting.choice !== 'ownRules';

/** Whether a scenario's choice waits for its players: a winner, and for „Pokonanie rywali” a rival. */
function waits(choice: Ending, players: EndingSeats | null): boolean {
  if (choice === 'ownRules') return false;
  return players === null || (choice === 'eliminate' && players.rivals.length === 0);
}

/** The one rule a scenario's choice writes, on at start: its conditions hold, then the human player
 *  wins, or loses and every rule stops at a deadline. */
function endingRule(id: RuleId, setting: RuleSetting, { human, rivals }: EndingSeats): Rule {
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
      return rule(
        setting.goods.map(({ good, amount }) => ({ op: 'GoodsGlobal', player: human, good, amount })),
        wins,
      );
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
function writtenFor(rule: Rule, choice: Ending): { setting: RuleSetting; players: EndingSeats } | null {
  const [first] = rule.conditions;
  const [action] = rule.actions;
  const human = action?.op === 'MissionWon' || action?.op === 'MissionFailed' ? action.player : null;
  if (typeof human !== 'number') return null;
  const alone = (setting: RuleSetting) => ({ setting, players: { human, rivals: [], allies: [] } });
  switch (choice) {
    case 'eliminate': {
      const rivals = rule.conditions.map((line) => (line.op === 'PlayerDied' ? line.player : null));
      const seats = rivals.filter((seat) => typeof seat === 'number');
      return seats.length === rivals.length
        ? { setting: { choice }, players: { human, rivals: seats, allies: [] } }
        : null;
    }
    case 'goods': {
      const goods = rule.conditions.flatMap((line) =>
        line.op === 'GoodsGlobal' && line.good !== null && line.amount !== null
          ? [{ good: line.good, amount: line.amount }]
          : [],
      );
      // A rule of more goods than the ending lists is the author's own.
      const read =
        goods.length > 0 && goods.length <= MAP_GOAL_GOODS_MAX && goods.length === rule.conditions.length;
      return read ? alone({ choice, goods }) : null;
    }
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

/**
 * What stands in `script` of what the editor wrote for the meta document's choice, judged by its own
 * shape whatever the map's kind: the ending's folder, with the setting its rule was written for, or null
 * where its rule is not the rule the editor writes for the seats the map has now (the author's edit),
 * and the goal table rows that count goods or people, with the setting they hold or null where they
 * hold another. A map without the players a choice names judges the rule by the seats it names.
 */
function writtenOf(meta: MetaDocument, script: ScriptDocument) {
  const { choice, folder: id } = meta.ending;
  const folder = id === undefined ? undefined : script.folders.find((one) => one.id === id);
  const [rule, ...others] = folder?.rules ?? [];
  const read = rule === undefined || others.length > 0 ? null : writtenFor(rule, choice);
  const seats = endingSeats(script);
  const untouched =
    rule !== undefined &&
    read !== null &&
    sameRule(endingRule(rule.id, read.setting, seats ?? read.players), rule);
  const rows = (script.goals ?? []).filter(endsMatch);
  return {
    folder: folder === undefined ? undefined : { folder, rule, read: untouched ? read : null },
    rows: { count: rows.length, setting: rowsSetting(rows, choice) },
  };
}

/** Whether the author changed what the editor wrote: the ending's rules, or the goal table's ending
 *  rows. */
function editedIn({ folder, rows }: ReturnType<typeof writtenOf>): boolean {
  return (folder !== undefined && folder.read === null) || (rows.count > 0 && rows.setting === null);
}

/** How the main map's ending stands: the choice, its numbers, and what the editor wrote for it. */
export function readEnding(meta: MetaDocument, script: ScriptDocument): EndingReading {
  const { choice } = meta.ending;
  const written = writtenOf(meta, script);
  const players = endingSeats(script);
  const skirmish = meta.kind === 'skirmish';
  const waiting = !skirmish && waits(choice, players);
  if (editedIn(written)) return { choice, setting: null, written: 'edited', waiting };
  const { folder, rows } = written;
  const plain = choice === 'eliminate' || choice === 'ownRules' ? { choice } : null;
  const setting = folder?.read?.setting ?? rows.setting ?? plain;
  // What the other kind of map writes is left over until the ending is written again.
  const leftover = skirmish ? folder !== undefined : rows.count > 0;
  if (leftover) return { choice, setting, written: 'outdated', waiting };
  if (skirmish) {
    const writesRow = choice === 'goods' || choice === 'inhabitants' || choice === 'soldiers';
    return { choice, setting, written: writesRow && rows.count === 0 ? 'none' : 'current', waiting };
  }
  if (choice === 'ownRules') return { choice, setting, written: 'current', waiting };
  const read = folder?.read;
  const rule = folder?.rule;
  if (read === undefined || read === null || rule === undefined) {
    return { choice, setting, written: 'none', waiting };
  }
  const current = players !== null && sameRule(endingRule(rule.id, read.setting, players), rule);
  return { choice, setting, written: current ? 'current' : 'outdated', waiting };
}

/** Refuses a setting whose numbers or names no rule or goal table row could hold. */
function checkedSetting(setting: EndingSetting): void {
  const amounts =
    'amount' in setting
      ? [setting.amount]
      : 'goods' in setting
        ? setting.goods.map((each) => each.amount)
        : [];
  for (const amount of amounts) {
    if (!Amount.safeParse(amount).success)
      throw new RangeError(`rules: an ending counts from 1, not ${amount}`);
  }
  if ('goods' in setting && (setting.goods.length === 0 || setting.goods.length > MAP_GOAL_GOODS_MAX)) {
    throw new RangeError(`rules: a goods ending counts 1 to ${MAP_GOAL_GOODS_MAX} goods`);
  }
  if (!writesRule(setting)) return;
  const { conditions, actions } = endingRule('r1', setting, { human: 0, rivals: [], allies: [] });
  const valid =
    conditions.every((line) => GoalLine.safeParse(line).success) &&
    actions.every((line) => ResultLine.safeParse(line).success);
  if (!valid) throw new RangeError(`rules: the format refuses the ending ${JSON.stringify(setting)}`);
}

/**
 * The main map's ending set to `setting`. A scenario's choice writes
 * one rule, on at start, into a folder of its own named `label` at the end of the rules, or nothing
 * while it waits for players or for „Własne reguły”; a skirmish's choice writes the goal table's
 * goods or people row, or no such row. What the editor wrote and nobody changed is rewritten, a rule
 * in place keeping its folder's and its own id, or goes when the new choice writes none there; rules
 * or rows the author changed stay or go as `edited` says, which a caller must give when
 * {@link readEnding} reads `edited`. The lines of other rules that name a rule that goes are emptied.
 */
export function setEnding(
  meta: MetaDocument,
  script: ScriptDocument,
  setting: EndingSetting,
  label: string,
  edited?: EditedEnding,
): EndingEdit {
  checkedSetting(setting);
  const written = writtenOf(meta, script);
  if (editedIn(written) && edited === undefined) {
    throw new Error('rules: the author changed the ending rules or rows; say whether they stay');
  }
  const { folder: own, rows } = written;
  const folder = own?.folder;
  const skirmish = meta.kind === 'skirmish';
  const players = endingSeats(script);
  const waiting = !skirmish && waits(setting.choice, players);
  const untouched = own !== undefined && own.read !== null;
  const removes = folder !== undefined && (untouched || edited === 'remove');
  let next = script;
  let id: FolderId | undefined;
  let removed: FolderId | null = null;
  if (!skirmish && writesRule(setting) && !waiting && players !== null) {
    const same = setting.choice === meta.ending.choice;
    const old = own?.rule;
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
      id = folder.id;
    } else {
      // The new ids follow the ones in place, so none of the rules that go hands its id on.
      const fresh = freeId(
        'f',
        script.folders.map((one) => one.id),
      );
      const ruleId = freeId('r', ruleIds(script));
      if (fresh === null || ruleId === null) {
        const removed = { folder: null, rows: 0 };
        return { ...unchanged(meta, script), removed, waiting, refused: 'noFreeId' };
      }
      id = fresh;
      const rule = endingRule(ruleId, setting, players);
      if (removes) {
        next = deleteFolder(next, folder.id);
        removed = folder.id;
      }
      const added = named<Folder>({ id, rules: [rule] }, storedLabel(label));
      next = { ...next, folders: inserted(next.folders, next.folders.length, added, MAX_LIST_ENTRIES) };
    }
  } else if (removes) {
    next = deleteFolder(next, folder.id);
    removed = folder.id;
  }
  const parts: ModelPart[] = next === script ? [] : ['rules'];
  let removedRows = 0;
  const keepsRows = rows.count > 0 && rows.setting === null && edited === 'keep';
  if (!keepsRows) {
    // A scenario's ending is its rule, so the rows that end a skirmish go.
    const goals = next.goals ?? [];
    const ending = skirmish ? endingRows(setting) : [];
    const table = withRows(goals, ending);
    if (table !== goals) {
      next = withGoals(next, table);
      parts.push('seats');
      if (ending.length === 0 || rows.setting === null) removedRows = rows.count;
    }
  }
  const ending = id === undefined ? { choice: setting.choice } : { choice: setting.choice, folder: id };
  const sameEnding = meta.ending.choice === ending.choice && meta.ending.folder === ending.folder;
  return {
    base: script,
    script: next,
    baseMeta: meta,
    meta: sameEnding ? meta : { ...meta, ending },
    step: ruleStep('ending'),
    parts,
    removed: { folder: removed, rows: removedRows },
    waiting,
    refused: null,
  };
}

/** The ending edit that leaves both documents as they are. */
function unchanged(meta: MetaDocument, script: ScriptDocument): MetaScriptEdit {
  return { base: script, script, baseMeta: meta, meta, step: ruleStep('ending'), parts: [] };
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
