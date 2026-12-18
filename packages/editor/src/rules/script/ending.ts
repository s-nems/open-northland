import { Amount, MAP_GOAL_GOODS_MAX, MAP_PLAYER_SLOTS, Seat } from '@open-northland/data';
import {
  ActionLine,
  ConditionLine,
  type Folder,
  type FolderId,
  MAX_LIST_ENTRIES,
  type Rule,
  type RuleId,
  type ScriptDocument,
  UnitId,
} from '@open-northland/map-format';
import { type EditorDocument, freeId, type ModelPart } from '../../model/index.js';
import { deleteFolder, deleteRules } from './delete.js';
import { type EditorScriptEdit, ruleStep } from './edit.js';
import {
  type MainBuilding,
  type MainBuildingPlan,
  type MainBuildingRefusal,
  type MainBuildingSeats,
  type MovedBuilding,
  mainBuildingsFor,
  planMainBuildings,
  readMainBuildings,
} from './main-building.js';
import { sameRule } from './references.js';
import { inserted, roomForRules, ruleIds, storedLabel } from './rules.js';
import { scriptIndex } from './used-by.js';
import { endingRows, endsMatch, rowsSetting, withRows, withVictory } from './victory-rows.js';

/** A choice of „Jak kończy się gra”, which the editor's document keeps. */
export type Ending = EditorDocument['ending']['choice'];

/** A good a goods ending counts, and how many of it; `amount` counts from 1. */
interface EndingGood {
  readonly good: string;
  readonly amount: number;
}

/** A choice with the numbers it takes; `amount` counts from 1. A goods ending is won once every good it
 *  lists is gathered; a main building ending names each seat's building, and the first for a seat counts. */
export type EndingSetting =
  | { readonly choice: 'eliminate' }
  | { readonly choice: 'ownRules' }
  | { readonly choice: 'goods'; readonly goods: readonly EndingGood[] }
  | { readonly choice: 'inhabitants' | 'soldiers'; readonly amount: number }
  | { readonly choice: 'timeLimit'; readonly seconds: number; readonly outcome: 'won' | 'lost' }
  | { readonly choice: 'mainBuilding'; readonly buildings: readonly MainBuilding[] };

/** What the map holds of its ending. */
export interface EndingReading {
  readonly choice: Ending;
  /** The choice with the numbers its written rules or victory table row hold; null where nothing written
   *  holds them. */
  readonly setting: EndingSetting | null;
  /**
   * What the editor wrote for the choice. `none`: nothing, where the choice writes something.
   * `current`: what it would write now. `outdated`: what it wrote for the other kind of map, or for
   * players or buildings the map no longer has. `edited`: ending rules that are not what the editor
   * writes, or victory table rows that count goods or people, that the choice does not write: the
   * author's to keep or drop.
   */
  readonly written: 'none' | 'current' | 'outdated' | 'edited';
  /** The choice writes a rule and waits for the players it names. */
  readonly waiting: boolean;
}

/** A change of the ending: the main map's script and the editor's document. */
export type EndingEdit = EditorScriptEdit & {
  /** What the edit took out with the last choice, for the toast with „Cofnij”: the folder of its
   *  rules, how many lines of other rules named a rule that went and are empty now, and how many
   *  victory table rows that count goods or people it wrote no row for. */
  readonly removed: { readonly folder: FolderId | null; readonly lines: number; readonly rows: number };
  /** The buildings a main building ending took out of their groups. */
  readonly moved: readonly MovedBuilding[];
  /** The choice waits for players, so the edit wrote no rule for it. */
  readonly waiting: boolean;
  /** The rules a choice writes found no folder, group or rule id left, or no room in the script for
   *  them or a group, so the edit changed nothing. */
  readonly refused: MainBuildingRefusal | null;
};

/** What the author decides about ending rules or victory table rows they changed: they stay, the rules
 *  as an ordinary folder, or go. */
export type EditedEnding = 'keep' | 'remove';

/** The names an ending writes in the author's language: a new folder's, and a new group's that holds
 *  the main building of `seat`. */
export interface EndingNames {
  readonly folder: string;
  readonly group: (seat: Seat) => string;
}

/** Editor design value: a choice that names players writes nothing
 *  while fewer seats are in use. */
const MIN_PLAYERS = 2;

/** The seats a scenario's ending rule names: the human player who wins or loses, and the rivals it
 *  must see out; the seats allied with the human player at the start need not go. */
interface EndingSeats {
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
  const inUse = script.seats.filter((row) => row.control !== 'none');
  const human = inUse.find((row) => row.control === 'human');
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

/**
 * The seats „Główny budynek” names on a map of `kind`: on a skirmish every seat in use that can die,
 * whom the game's last-one-standing rule sees out; on a scenario the human seat of {@link endingSeats}
 * and its rivals, the human seat winning once every rival with a building lost. Null while a
 * scenario lacks those players.
 */
export function mainBuildingSeats(
  kind: EditorDocument['kind'],
  script: ScriptDocument,
): MainBuildingSeats | null {
  const bySeat = (a: Seat, b: Seat) => a - b;
  if (kind === 'skirmish') {
    const seats = script.seats.filter((row) => row.control !== 'none' && row.neverDies !== true);
    return { seats: seats.map((row) => row.seat).sort(bySeat), winner: null };
  }
  const players = endingSeats(script);
  if (players === null) return null;
  const { human, rivals } = players;
  return { seats: [human, ...rivals].sort(bySeat), winner: { human, rivals } };
}

/** Whether `choice` writes rules on a map of `kind`: every choice but „Własne reguły” on a scenario, and
 *  „Główny budynek” on a skirmish too. */
export function writesRules(kind: EditorDocument['kind'], choice: Ending): boolean {
  return choice === 'mainBuilding' || (kind === 'scenario' && choice !== 'ownRules');
}

/** A choice that writes one rule on a scenario. */
type OneRuleSetting = Exclude<EndingSetting, { readonly choice: 'ownRules' | 'mainBuilding' }>;

const writesOneRule = (setting: EndingSetting): setting is OneRuleSetting =>
  setting.choice !== 'ownRules' && setting.choice !== 'mainBuilding';

/** Whether a scenario's choice waits for its players: a winner, and for „Pokonanie rywali” and
 *  „Główny budynek” a rival. */
function waits(choice: Ending, players: EndingSeats | null): boolean {
  if (choice === 'ownRules') return false;
  const rivalled = choice === 'eliminate' || choice === 'mainBuilding';
  return players === null || (rivalled && players.rivals.length === 0);
}

/** The one rule a scenario's choice writes, on at start: its conditions hold, then the human player
 *  wins, or loses and every rule stops at a deadline. */
function endingRule(id: RuleId, setting: OneRuleSetting, { human, rivals }: EndingSeats): Rule {
  const rule = (conditions: ConditionLine[], actions: ActionLine[]): Rule => ({
    id,
    active: true,
    require: 'all',
    conditions,
    actions,
  });
  const wins: ActionLine[] = [{ kind: 'winMatch', seat: human }];
  switch (setting.choice) {
    case 'eliminate':
      return rule(
        rivals.map((player) => ({ kind: 'seatDefeated', seat: player })),
        wins,
      );
    case 'goods':
      return rule(
        setting.goods.map(({ good, amount }) => ({ kind: 'goodsAmount', seat: human, good, amount })),
        wins,
      );
    case 'inhabitants':
      return rule([{ kind: 'inhabitantCount', seat: human, count: setting.amount }], wins);
    case 'soldiers':
      return rule([{ kind: 'soldierCount', seat: human, count: setting.amount }], wins);
    case 'timeLimit':
      return rule(
        [{ kind: 'timePassed', seconds: setting.seconds }],
        setting.outcome === 'won'
          ? wins
          : [{ kind: 'loseMatch', seat: human }, { kind: 'switchOffAllRules' }],
      );
  }
}

/** The setting and players a rule holds where the writer puts them for `choice`; null where they are
 *  not there. */
function writtenFor(
  rule: Rule,
  choice: OneRuleSetting['choice'],
): { setting: OneRuleSetting; players: EndingSeats } | null {
  const [first] = rule.conditions;
  const [action] = rule.actions;
  const human = action?.kind === 'winMatch' || action?.kind === 'loseMatch' ? action.seat : null;
  if (typeof human !== 'number') return null;
  const alone = (setting: OneRuleSetting) => ({ setting, players: { human, rivals: [], allies: [] } });
  switch (choice) {
    case 'eliminate': {
      const rivals = rule.conditions.map((line) => (line.kind === 'seatDefeated' ? line.seat : null));
      const seats = rivals.filter((seat) => typeof seat === 'number');
      return seats.length === rivals.length
        ? { setting: { choice }, players: { human, rivals: seats, allies: [] } }
        : null;
    }
    case 'goods': {
      const goods = rule.conditions.flatMap((line) =>
        line.kind === 'goodsAmount' && line.good !== null && line.amount !== null
          ? [{ good: line.good, amount: line.amount }]
          : [],
      );
      // A rule of more goods than the ending lists is the author's own.
      const read =
        goods.length > 0 && goods.length <= MAP_GOAL_GOODS_MAX && goods.length === rule.conditions.length;
      return read ? alone({ choice, goods }) : null;
    }
    case 'inhabitants':
      if (first?.kind !== 'inhabitantCount' || first.count === null) return null;
      return alone({ choice, amount: first.count });
    case 'soldiers':
      if (first?.kind !== 'soldierCount' || first.count === null) return null;
      return alone({ choice, amount: first.count });
    case 'timeLimit':
      if (first?.kind !== 'timePassed' || first.seconds === null) return null;
      return alone({ choice, seconds: first.seconds, outcome: action?.kind === 'winMatch' ? 'won' : 'lost' });
  }
}

/** The ending's folder read for its choice: the setting, and for a choice of one rule that rule. */
type FolderRead =
  | { readonly setting: OneRuleSetting; readonly rule: Rule }
  | { readonly setting: Extract<EndingSetting, { readonly choice: 'mainBuilding' }> };

/** `folder` read as what the editor writes for `choice`, judged by its own shape whatever the map's
 *  kind; null where it is not that (the author's edit). A map without the players a choice of one rule
 *  names judges that rule by the seats it names. */
function readFolder(folder: Folder, choice: Ending, script: ScriptDocument): FolderRead | null {
  if (choice === 'mainBuilding') {
    const buildings = readMainBuildings(folder, script);
    return buildings === null ? null : { setting: { choice, buildings } };
  }
  const [rule, ...others] = folder.rules;
  if (choice === 'ownRules' || rule === undefined || others.length > 0) return null;
  const read = writtenFor(rule, choice);
  if (read === null) return null;
  const untouched = sameRule(endingRule(rule.id, read.setting, endingSeats(script) ?? read.players), rule);
  return untouched ? { setting: read.setting, rule } : null;
}

/** What stands in `script` of what the editor wrote for its document's choice: the ending's folder with
 *  what it reads as, and the victory table rows that count goods or people, with the setting they hold
 *  or null where they hold another. */
function writtenOf(editor: EditorDocument, script: ScriptDocument) {
  const { choice, folder: id } = editor.ending;
  const folder = id === undefined ? undefined : script.folders.find((one) => one.id === id);
  const rows = script.victory.filter(endsMatch);
  return {
    folder: folder === undefined ? undefined : { folder, read: readFolder(folder, choice, script) },
    rows: { count: rows.length, setting: rowsSetting(rows, choice) },
  };
}

/** Whether the author changed what the editor wrote: the ending's rules, or the victory table's ending
 *  rows. */
function editedIn({ folder, rows }: ReturnType<typeof writtenOf>): boolean {
  return (folder !== undefined && folder.read === null) || (rows.count > 0 && rows.setting === null);
}

/** Whether `rules` are `written`, rule by rule with their ids. */
function sameRules(written: readonly Rule[], rules: readonly Rule[]): boolean {
  return (
    written.length === rules.length &&
    written.every((rule, at) => {
      const other = rules[at];
      return other !== undefined && other.id === rule.id && sameRule(rule, other);
    })
  );
}

/** Whether `a` and `b` hold the same seats. */
function sameSeats(a: readonly Seat[] | undefined, b: readonly Seat[] | undefined): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((seat) => right.has(seat));
}

/** Whether `folder`, read as `read`, is what its choice writes now on a map of `kind`; a main building
 *  ending also for the seats `decided` it was written for, so a seat that joined since gets its
 *  building. */
function writtenNow(
  kind: EditorDocument['kind'],
  script: ScriptDocument,
  folder: Folder,
  read: FolderRead,
  decided: readonly Seat[] | undefined,
): boolean {
  if ('rule' in read) {
    const players = endingSeats(script);
    return players !== null && sameRule(endingRule(read.rule.id, read.setting, players), read.rule);
  }
  const players = mainBuildingSeats(kind, script);
  if (players === null || !sameSeats(players.seats, decided)) return false;
  const buildings = mainBuildingsFor(script, players, read.setting.buildings);
  const plan = planMainBuildings(script, players, buildings, folder);
  return !('refused' in plan) && plan.script === script && sameRules(plan.rules, folder.rules);
}

/** How the main map's ending stands: the choice, its numbers, and what the editor wrote for it. */
export function readEnding(editor: EditorDocument, script: ScriptDocument): EndingReading {
  const { choice } = editor.ending;
  const written = writtenOf(editor, script);
  const skirmish = editor.kind === 'skirmish';
  const waiting = !skirmish && waits(choice, endingSeats(script));
  if (editedIn(written)) return { choice, setting: null, written: 'edited', waiting };
  const { folder, rows } = written;
  const plain = choice === 'eliminate' || choice === 'ownRules' ? { choice } : null;
  const setting = folder?.read?.setting ?? rows.setting ?? plain;
  const rules = writesRules(editor.kind, choice);
  // What the other kind of map writes is left over until the ending is written again.
  const leftover = skirmish && !rules ? folder !== undefined : rows.count > 0;
  if (leftover) return { choice, setting, written: 'outdated', waiting };
  if (!rules) {
    const writesRow = skirmish && (choice === 'goods' || choice === 'inhabitants' || choice === 'soldiers');
    return { choice, setting, written: writesRow && rows.count === 0 ? 'none' : 'current', waiting };
  }
  const read = folder?.read;
  if (folder === undefined || read === undefined || read === null) {
    return { choice, setting, written: 'none', waiting };
  }
  const now = writtenNow(editor.kind, script, folder.folder, read, editor.ending.seats);
  return { choice, setting, written: now ? 'current' : 'outdated', waiting };
}

/** Refuses a setting whose numbers or names no rule or victory table row could hold. */
function checkedSetting(setting: EndingSetting): void {
  if (setting.choice === 'mainBuilding') {
    if (setting.buildings.length > MAP_PLAYER_SLOTS)
      throw new RangeError(`rules: a main building ending names at most ${MAP_PLAYER_SLOTS} seats`);
    for (const { seat, unit } of setting.buildings) {
      if (!Seat.safeParse(seat).success || !UnitId.safeParse(unit).success)
        throw new RangeError(`rules: no main building ${unit} for seat ${seat}`);
    }
    return;
  }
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
  if (!writesOneRule(setting)) return;
  const { conditions, actions } = endingRule('r1', setting, { human: 0, rivals: [], allies: [] });
  const valid =
    conditions.every((line) => ConditionLine.safeParse(line).success) &&
    actions.every((line) => ActionLine.safeParse(line).success);
  if (!valid) throw new RangeError(`rules: the format refuses the ending ${JSON.stringify(setting)}`);
}

/** The rules `setting` writes on a map of `kind`, with the script they need (a main building ending's
 *  groups, none where no seat has a building); null where it writes none: a choice of no rules or a map
 *  without its players. `own` is the ending's folder rewritten in place, whose rules give their ids. */
function plannedRules(
  kind: EditorDocument['kind'],
  script: ScriptDocument,
  setting: EndingSetting,
  own: { readonly folder: Folder; readonly read: FolderRead } | undefined,
  names: EndingNames,
): MainBuildingPlan | { readonly refused: MainBuildingRefusal } | null {
  if (!writesRules(kind, setting.choice)) return null;
  if (setting.choice === 'mainBuilding') {
    const players = mainBuildingSeats(kind, script);
    if (players === null) return null;
    const buildings = mainBuildingsFor(script, players, setting.buildings);
    return planMainBuildings(script, players, buildings, own?.folder, names.group);
  }
  const players = endingSeats(script);
  if (players === null || !writesOneRule(setting)) return null;
  const id =
    (own !== undefined && 'rule' in own.read ? own.read.rule.id : null) ?? freeId('r', ruleIds(script));
  if (id === null) return { refused: 'noFreeId' };
  return { script, rules: [endingRule(id, setting, players)], moved: [] };
}

/**
 * `script` with `folder`'s rules replaced by `rules`: the rules whose ids stay keep their names, and the
 * folder its own, while the choice stays (`same`); else the folder takes `label`. The lines of other
 * rules that name a rule that goes are emptied. The same script where nothing changes.
 */
function rewrittenFolder(
  script: ScriptDocument,
  folder: Folder,
  rules: readonly Rule[],
  same: boolean,
  label: string,
): ScriptDocument {
  const labels = new Map(folder.rules.map((rule) => [rule.id, rule.label]));
  const placed = rules.map((rule) => named(rule, same ? labels.get(rule.id) : undefined));
  if (same && sameRules(placed, folder.rules)) return script;
  const staying = new Set(rules.map((rule) => rule.id));
  const gone = folder.rules.filter((rule) => !staying.has(rule.id)).map((rule) => rule.id);
  const cleared = gone.length === 0 ? script : deleteRules(script, gone, 'clear').script;
  const kept = named<Folder>({ id: folder.id, rules: placed }, same ? folder.label : storedLabel(label));
  return { ...cleared, folders: cleared.folders.map((one) => (one.id === folder.id ? kept : one)) };
}

/** The lines of rules outside `folder` that name one of its rules `gone`, which their going empties. */
function emptiedLines(script: ScriptDocument, folder: Folder, gone: readonly RuleId[]): number {
  const inside = new Set(folder.rules.map((rule) => rule.id));
  const index = scriptIndex({ script });
  return gone.reduce(
    (count, id) =>
      count + index.usesOf(id).filter((use) => use.where === 'line' && !inside.has(use.rule)).length,
    0,
  );
}

/**
 * The main map's ending set to `setting`. A choice that writes rules (`writesRules`) writes them, on at
 * start, into a folder of its own named `names.folder` at the end of the rules, or nothing while it
 * waits for players, a main building ending also its buildings' groups (`planMainBuildings`) and, in
 * the editor's document, the seats it names; a skirmish's choice writes the victory table's goods or
 * people row, or no such row. What the editor
 * wrote and nobody changed is rewritten, its rules in place keeping their folder's and their own ids,
 * or goes when the new choice writes none there; rules or rows the author changed stay or go as
 * `edited` says, which a caller must give when {@link readEnding} reads `edited`. The lines of other
 * rules that name a rule that goes are emptied.
 */
export function setEnding(
  editor: EditorDocument,
  script: ScriptDocument,
  setting: EndingSetting,
  names: EndingNames,
  edited?: EditedEnding,
): EndingEdit {
  checkedSetting(setting);
  const written = writtenOf(editor, script);
  if (editedIn(written) && edited === undefined) {
    throw new Error('rules: the author changed the ending rules or rows; say whether they stay');
  }
  const { folder: own, rows } = written;
  const folder = own?.folder;
  const skirmish = editor.kind === 'skirmish';
  const waiting = !skirmish && waits(setting.choice, endingSeats(script));
  const read = own?.read ?? null;
  const removes = folder !== undefined && (read !== null || edited === 'remove');
  const same = setting.choice === editor.ending.choice;
  // A rewrite in place keeps the ids other rules name: the one rule's, or the main building rules' by seat.
  const inPlace =
    folder !== undefined && read !== null && 'rule' in read === (setting.choice !== 'mainBuilding');
  const planned = waiting
    ? null
    : plannedRules(editor.kind, script, setting, inPlace ? { folder, read } : undefined, names);
  const refusal = (why: MainBuildingRefusal): EndingEdit => ({
    ...unchanged(editor, script),
    removed: { folder: null, lines: 0, rows: 0 },
    moved: [],
    waiting,
    refused: why,
  });
  if (planned !== null && 'refused' in planned) return refusal(planned.refused);
  let next = planned?.script ?? script;
  let id: FolderId | undefined;
  let removed: FolderId | null = null;
  let lines = 0;
  if (planned !== null && inPlace) {
    if (!roomForRules(script, planned.rules.length - folder.rules.length)) return refusal('listFull');
    const staying = new Set(planned.rules.map((rule) => rule.id));
    const gone = folder.rules.filter((rule) => !staying.has(rule.id)).map((rule) => rule.id);
    lines = emptiedLines(script, folder, gone);
    next = rewrittenFolder(next, folder, planned.rules, same, names.folder);
    id = folder.id;
  } else if (planned !== null) {
    // The new ids follow the ones in place, so none of the rules that go hands its id on.
    const fresh = freeId(
      'f',
      script.folders.map((one) => one.id),
    );
    // The folder that goes frees its rules first.
    const freed = removes ? folder.rules.length : 0;
    if (fresh === null) return refusal('noFreeId');
    if (!roomForRules(script, planned.rules.length - freed)) return refusal('listFull');
    id = fresh;
    if (removes) {
      lines = emptiedLines(
        script,
        folder,
        folder.rules.map((rule) => rule.id),
      );
      next = deleteFolder(next, folder.id);
      removed = folder.id;
    }
    const added = named<Folder>({ id, rules: [...planned.rules] }, storedLabel(names.folder));
    next = { ...next, folders: inserted(next.folders, next.folders.length, added, MAX_LIST_ENTRIES) };
  } else if (removes) {
    lines = emptiedLines(
      script,
      folder,
      folder.rules.map((rule) => rule.id),
    );
    next = deleteFolder(next, folder.id);
    removed = folder.id;
  }
  const parts: ModelPart[] =
    next === script ? [] : next.units === script.units ? ['rules'] : ['units', 'rules'];
  let removedRows = 0;
  const keepsRows = rows.count > 0 && rows.setting === null && edited === 'keep';
  if (!keepsRows) {
    // A scenario's ending is its rule, so the rows that end a skirmish go.
    const ending = skirmish ? endingRows(setting) : [];
    const table = withRows(next.victory, ending);
    if (table !== next.victory) {
      next = withVictory(next, table);
      parts.push('seats');
      if (ending.length === 0 || rows.setting === null) removedRows = rows.count;
    }
  }
  // A main building ending keeps the seats it was written for: one among them without a rule has none.
  const players =
    setting.choice === 'mainBuilding' && planned !== null ? mainBuildingSeats(editor.kind, script) : null;
  const ending: EditorDocument['ending'] = {
    choice: setting.choice,
    ...(id === undefined ? {} : { folder: id }),
    ...(players === null ? {} : { seats: [...players.seats] }),
  };
  const sameEnding =
    editor.ending.choice === ending.choice &&
    editor.ending.folder === ending.folder &&
    (editor.ending.seats === undefined
      ? ending.seats === undefined
      : sameSeats(editor.ending.seats, ending.seats));
  return {
    base: script,
    script: next,
    baseEditor: editor,
    editor: sameEnding ? editor : { ...editor, ending },
    step: ruleStep('ending'),
    parts,
    removed: { folder: removed, lines, rows: removedRows },
    moved: planned?.moved ?? [],
    waiting,
    refused: null,
  };
}

/** The ending edit that leaves both documents as they are. */
function unchanged(editor: EditorDocument, script: ScriptDocument): EditorScriptEdit {
  return { base: script, script, baseEditor: editor, editor, step: ruleStep('ending'), parts: [] };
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
