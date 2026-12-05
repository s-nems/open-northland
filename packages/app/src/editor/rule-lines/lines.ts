import {
  actionRowSentence,
  actionRows,
  conditionFlips,
  EQUIPMENT_FIELD,
  type EquipmentOffer,
  type Family,
  type Flip,
  familyOf,
  goalSentence,
  isPeopleLine,
  lineFlips,
  NO_OWN_GROUPS,
  type OptionalPart,
  originalNames,
  type PeopleLine,
  pageFields,
  type RuleSituation,
  repeatTimes,
  resultSentence,
  type Sentence,
  type SentenceContext,
  type Shortcut,
  seatIn,
  timeReadings,
  unfilledSlots,
  unshownFields,
  wordedChoices,
} from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  RESULT_FIELDS,
  type Rule,
  storedIn,
} from '@open-northland/map-format';

export type LineList = 'conditions' | 'actions';

/** A line of the opened rule as „Warunki” or „Skutki” show it: an action row a shortcut wrote reads as
 *  one line. */
export interface LineView {
  readonly list: LineList;
  /** Its first line in the list. */
  readonly index: number;
  readonly sentence: Sentence;
  /** The script names it writes, for „Oryginalne nazwy”. */
  readonly names: readonly string[];
  /** The pause the editor writes as the last condition of a repeating rule. */
  readonly pause: boolean;
  /** A price of the tribute the action before it opens or prices, drawn as part of the opening. */
  readonly follows?: boolean;
  /** The shortcut the action starts, on while it writes both lines. */
  readonly shortcut: { readonly shortcut: Shortcut; readonly on: boolean } | null;
  /** Each flag of the line, which its words read rather than a slot, with the sentence the line reads
   *  once it is flipped. */
  readonly flips: readonly Flip[];
  /** The fields the sentence leaves out and shows no slot of, as a whole-map reveal its area. */
  readonly unshown: readonly string[];
  /** The fields the sentence reads in its words that choose among more than two values, as a
   *  comparison; a chooser lists the sentences the line reads with each. */
  readonly choices: readonly string[];
  /** What the „Więcej” menu's entry of a field of `unshown` says, where its noun says too little. */
  readonly unshownLabels?: Readonly<Record<string, string>>;
  /** The family of kinds whose chooser switches the line to another; absent for a line of none. */
  readonly family?: Family;
  /** Its options that are on or off, each an icon at the line's end. */
  readonly toggles: readonly LineToggle[];
  /** What the line says beyond its words, each a few characters at its end. */
  readonly marks: readonly LineMark[];
  /** The fields of its filled slots that lead somewhere, as to a briefing page the map has: a button
   *  beside the slot goes there. */
  readonly leads: readonly string[];
  /** The seat a slot of the line names, by its field; undefined for any other slot. */
  seat(field: string): number | undefined;
  /** What the line stores in field `field`: the id of the place or group a slot names, among others. */
  stored(field: string): unknown;
}

/** An option of a line: an icon, joined by its short name while the option is on; the tip says what
 *  it does. */
export interface LineToggle {
  readonly field: string;
  readonly glyph: string;
  readonly label: string;
  readonly tip: string;
  readonly on: boolean;
}

/** A fact about a line in a glyph or a few characters, its whole meaning in the tip; one with `go` is
 *  a button, which `go` follows. */
export interface LineMark {
  /** Its name among the line's marks, which its button is found by. */
  readonly key: string;
  readonly text: string;
  readonly glyph?: string;
  readonly tip: string;
  readonly tone: 'plain' | 'quiet' | 'warning';
  readonly go?: (from: HTMLButtonElement) => void;
}

/** A slot of the opened rule the author has not filled, and the optional part it stands in. */
export interface EmptySlot {
  readonly list: LineList;
  readonly index: number;
  readonly field: string;
  readonly within: OptionalPart | null;
}

const NAME_JOINER = ' / ';
/** The names the original's script spells a line's kind by; a kind of our own keeps its name. */
const spelled = (table: 'goals' | 'results', kind: string): string =>
  originalNames(table, kind).join(NAME_JOINER) || kind;
const goalName = (line: ConditionLine): string => spelled('goals', line.kind);
const resultName = (line: ActionLine): string => spelled('results', line.kind);

/** The family part of a line's view: its family where its kind has one. */
function familyPart(table: 'goals' | 'results', kind: string): { readonly family?: Family } {
  const family = familyOf(table, kind)?.family;
  return family === undefined ? {} : { family };
}

/** The conditions of `rule`, each `timePassed` read in the role the rule gives it. */
export function conditionLines(rule: Rule, situation: RuleSituation, context: SentenceContext): LineView[] {
  const readings = timeReadings(rule, situation);
  const { pause } = repeatTimes(rule);
  return rule.conditions.map((line, index) => {
    const reading = readings[index];
    const sentence = goalSentence(line, context, reading);
    return {
      list: 'conditions',
      index,
      sentence,
      names: [goalName(line)],
      pause: index === pause && reading === 'pause',
      shortcut: null,
      flips: conditionFlips(line, (flipped) => goalSentence(flipped, context, reading)),
      unshown: unshownFields(GOAL_FIELDS[line.kind], sentence),
      choices: wordedChoices(GOAL_FIELDS[line.kind]),
      ...familyPart('goals', line.kind),
      toggles: [],
      marks: [],
      leads: pageFields(line, GOAL_FIELDS[line.kind], context),
      seat: (field) => seatIn(line, 'conditions', field),
      stored: (field) => storedIn(line, field),
    };
  });
}

/** Whether the equipment of a line that gives people is offered, and the mark that says why not on a
 *  map whose equip lines the game refuses: its few words and its whole reason. */
export interface EquipmentLines {
  offer(line: PeopleLine): EquipmentOffer;
  readonly refused: { readonly text: string; readonly tip: string };
}

/** The key of the mark of a line whose equipment the map refuses. */
const EQUIPMENT_MARK = 'equipment';

/** `sentence` without the part of field `field` it leaves out. */
const withoutHidden = (sentence: Sentence, field: string): Sentence =>
  sentence.filter((part) => part.kind !== 'optional' || part.shown || part.field !== field);

/**
 * The actions of `rule` as rows: a shortcut's two lines are one row, read from its first line, and a
 * line that gives people reads its equipment along. The line's menu offers the equipment where
 * `equipment` offers it, and a map that refuses it says so in a mark.
 */
export function actionLines(
  rule: Rule,
  situation: RuleSituation,
  context: SentenceContext,
  equipment: EquipmentLines,
): LineView[] {
  return actionRows(rule.actions, situation.ownGroups ?? NO_OWN_GROUPS).map((row) => {
    const { index, count, shortcut } = row;
    const line = rule.actions[index];
    if (line === undefined) throw new RangeError(`rules: no action ${index} in ${rule.id}`);
    const lines = rule.actions.slice(index, index + count);
    // The shortcut's switch stands beside the row, so its words are not read twice.
    const read = actionRowSentence(rule.actions, row, context, true);
    const before = rule.actions[index - 1];
    const follows =
      line.kind === 'addTributeGoods' &&
      (before?.kind === 'openTribute' || before?.kind === 'addTributeGoods') &&
      before.tribute === line.tribute;
    const offer = isPeopleLine(line) ? equipment.offer(line) : 'none';
    const sentence = offer === 'offered' ? read : withoutHidden(read, EQUIPMENT_FIELD);
    const marks: LineMark[] =
      offer === 'refused' ? [{ key: EQUIPMENT_MARK, ...equipment.refused, tone: 'quiet' }] : [];
    return {
      list: 'actions',
      index,
      sentence,
      names: lines.map(resultName),
      pause: false,
      follows,
      shortcut: shortcut === null ? null : { shortcut, on: count === 2 },
      flips: lineFlips(line, 'actions', (flipped) => resultSentence(flipped, context)),
      unshown: unshownFields(RESULT_FIELDS[line.kind], sentence),
      choices: wordedChoices(RESULT_FIELDS[line.kind]),
      ...familyPart('results', line.kind),
      toggles: [],
      marks,
      leads: pageFields(line, RESULT_FIELDS[line.kind], context),
      seat: (field) => seatIn(line, 'actions', field),
      stored: (field) => storedIn(line, field),
    };
  });
}

/** The slots `lines` show unfilled, in order: what „Uzupełnij” names. */
export function emptySlots(lines: readonly LineView[]): EmptySlot[] {
  return lines.flatMap(({ list, index, sentence }) =>
    unfilledSlots(sentence).map((slot) => ({ list, index, ...slot })),
  );
}
