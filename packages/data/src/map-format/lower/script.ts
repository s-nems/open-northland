import type { TerrainEntities } from '../../schema/maps/entities.js';
import {
  type LoweredMapScript,
  type LoweredRule,
  type MapSectionLine,
  PLAYER_COLOR_NAMES,
} from '../../schema/maps/script.js';
import type { MapText } from '../../schema/maps/strings.js';
import { emptyScriptRows, foldScriptSection, type ScriptRows } from '../../script-lines/sections.js';
import { decimalCode, safeInt } from '../../script-lines/tokens.js';
import { idNumber } from '../ids.js';
import {
  FIRST_SEEN_KEY,
  type Group,
  NO_GOAL_TEXT,
  PAPER_KIND_CODES,
  type Paper,
  type RawSection,
  RULE_REQUIREMENTS,
  type Rule,
  type ScriptDocument,
  SEAT_LINE_KEYS,
  SEAT_PLAYER_TYPES,
} from '../script.js';
import type { StringsDocument } from '../strings.js';
import { lowerComputerSeat } from './computer.js';
import { type LineScope, lowerGoal, lowerResult } from './lines.js';
import { lowerModules } from './modules.js';
import { type LoweringNames, type LoweringRows, loweringNames } from './names.js';
import { byId } from './refusal.js';
import { lowerUnits } from './units.js';

/** What a script document is lowered beside: the map's other documents. */
export interface ScriptSurroundings {
  /** The texts of the map's strings document, which a seat's name is read from; none names no seat. */
  readonly texts?: StringsDocument['texts'];
  /** The ids of the map's sub-maps, in the order of its meta document. */
  readonly subMaps?: readonly string[];
}

/** A script document as the world build reads it. */
export interface LoweredScript {
  readonly script: LoweredMapScript;
  /** The authored placements, each kind in the order of the document's units. */
  readonly entities: TerrainEntities;
}

/** The script sections whose lines the lowering writes. */
const SEAT_LINE_SECTION = 'playermisc';
const AI_SECTION = 'aidata';
/** The rule header lines a rule's `unparsed` holds for the fields that could not hold them. */
const LABEL_KEY = 'debuginfo';
const GOAL_TEXT_KEY = 'description';

/** The parameter of a paper that names nothing. */
const NO_PAPER_PARAM = 0;

/** The sections whose rows the game reads in order, so a row kept as a line stands at its place. */
const PAPERS_SECTION = 'specialitems';
const PERMISSIONS_SECTION = 'allowedthings';
/** The section of the weather rows (MAP-FORMAT.md "Start"), which an edit of the list keeps its lines in. */
export const WEATHER_SECTION = 'misc_weather';
const GOALS_SECTION = 'misc_multiplayer_goals';
const TRADES_SECTION = 'misc_tradeagreement';
const ORDERED_SECTIONS: ReadonlySet<string> = new Set([
  PAPERS_SECTION,
  PERMISSIONS_SECTION,
  WEATHER_SECTION,
  GOALS_SECTION,
  TRADES_SECTION,
]);

/** A row kept as a line, with its place among the typed rows of its list when it has one. */
interface Placed {
  readonly at?: number | undefined;
}

/**
 * Walks a list in the order the source held it: each typed row to `place`, and each line of `kept`
 * to `read` before the typed row its `at` counts up to. A line without a place, or past the list's
 * end, comes after the typed rows.
 */
function inSourceOrder<Row, Line extends Placed>(
  typed: readonly Row[],
  kept: readonly Line[],
  place: (row: Row, index: number) => void,
  read: (line: Line) => void,
): void {
  const placed = kept.filter((line) => line.at !== undefined).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  let next = 0;
  for (const [index, row] of typed.entries()) {
    for (; next < placed.length && (placed[next]?.at ?? 0) <= index; next++) read(placed[next] as Line);
    place(row, index);
  }
  for (const line of placed.slice(next)) read(line);
  for (const line of kept) if (line.at === undefined) read(line);
}

/** A text of the strings document as a map text; undefined for a record without a language. */
function textOf(texts: StringsDocument['texts'] | undefined, id: string): MapText | undefined {
  const text = texts?.[id as keyof StringsDocument['texts']];
  return text === undefined || Object.keys(text).length === 0 ? undefined : text;
}

function lowerRoster(
  document: ScriptDocument,
  names: LoweringNames,
  texts: StringsDocument['texts'] | undefined,
  rows: ScriptRows,
  /** The lines kept of `section`, each with its place in the section's list. */
  keptOf: (section: string) => readonly RawSection[],
): void {
  const read = (line: RawSection): void => readKeptLine(rows, line);
  const seatLine = (key: string, ...values: number[]): void => {
    rows.misc.push({ section: SEAT_LINE_SECTION, key, values: values.map(String) });
  };
  for (const [index, entry] of document.seats.entries()) {
    const { seat } = entry;
    if (rows.seats.has(seat)) continue;
    rows.seats.add(seat);
    const name = entry.name === undefined ? undefined : textOf(texts, entry.name);
    rows.players.push({
      player: seat,
      type: SEAT_PLAYER_TYPES[entry.type],
      tribeId: names.seatTribe(entry.tribe, `seats.${index}.tribe`),
      colorId: PLAYER_COLOR_NAMES.indexOf(entry.colour),
      ...(name === undefined ? {} : { name }),
    });
    if (entry.name !== undefined) seatLine(SEAT_LINE_KEYS.name, seat, idNumber(entry.name));
    if (entry.shortName !== undefined) seatLine(SEAT_LINE_KEYS.shortName, seat, idNumber(entry.shortName));
    if (entry.neverDies === true) seatLine(SEAT_LINE_KEYS.neverDies, seat);
  }
  for (const { from, to, stance } of document.relations) rows.diplomacy.push({ from, to, state: stance });
  for (const { kind, a, b } of document.relationLocks) {
    if (kind === 'noFirstSeenMessage') seatLine(FIRST_SEEN_KEY, a, b);
    else rows.relationFlags.push({ kind, a, b });
  }

  const { lobby } = document;
  if (lobby !== undefined) {
    rows.multiplayer = {
      slotOptions: lobby.offers.map(({ seat, allowed }) => ({
        player: seat,
        allowed: allowed.map((control) => SEAT_PLAYER_TYPES[control]),
      })),
      hiddenSlots: [...lobby.hidden],
      ...(lobby.fixedColours ? { fixedColors: true } : {}),
      other: [],
    };
  }
  const { goals } = document;
  if (goals !== undefined) rows.multiplayerGoals = [];
  inSourceOrder(
    goals ?? [],
    keptOf(GOALS_SECTION),
    (goal, index) => {
      rows.multiplayerGoals?.push(
        goal.kind !== 'goods'
          ? goal
          : {
              kind: 'goods',
              goods: goal.goods.map(({ good, amount }, at) => ({
                good: names.good(good, `goals.${index}.goods.${at}.good`),
                amount,
              })),
            },
      );
    },
    read,
  );

  const { papers, permissions, weather } = document.start;
  inSourceOrder(
    papers,
    keptOf(PAPERS_SECTION),
    (paper, index) => {
      const param = paperParam(names, paper, `start.papers.${index}`);
      rows.specialItems.push({ player: paper.seat, kind: PAPER_KIND_CODES[paper.kind], param });
    },
    read,
  );
  inSourceOrder(
    permissions,
    keptOf(PERMISSIONS_SECTION),
    (row, index) => {
      const where = `start.permissions.${index}`;
      const typeOf = row.kind === 'job' ? names.job : row.kind === 'house' ? names.houseType : names.good;
      rows.permissions.push({
        player: row.seat,
        tribe: names.seatTribe(row.tribe, `${where}.tribe`),
        kind: row.kind,
        typeId: typeOf(row.name, `${where}.name`),
        allowed: row.allowed,
      });
    },
    read,
  );
  inSourceOrder(weather, keptOf(WEATHER_SECTION), (rectangle) => rows.weather.push(rectangle), read);
}

/** The game's parameter of a starting paper: the type id of the house, job or good it names, or the
 *  code of none. */
function paperParam(names: LoweringNames, paper: Paper, where: string): number {
  if ('house' in paper) return names.houseType(paper.house, `${where}.house`);
  if ('job' in paper) return names.job(paper.job, `${where}.job`);
  if ('good' in paper) return names.good(paper.good, `${where}.good`);
  return NO_PAPER_PARAM;
}

/**
 * The names, palettes and trades the groups carry, as the rows of their sections. `keptTrades` are
 * the trades kept as lines: each stands at its place among the trades of the group whose number it
 * names, and one of a number no buildings group holds after them all.
 */
function lowerGroupRows(
  groups: readonly Group[],
  names: LoweringNames,
  rows: ScriptRows,
  keptTrades: readonly RawSection[],
): void {
  const keptOf = new Map<number | undefined, RawSection[]>();
  for (const line of keptTrades) {
    const number = safeInt(line.values[0]);
    keptOf.set(number, [...(keptOf.get(number) ?? []), line]);
  }
  const read = (line: RawSection): void => readKeptLine(rows, line);
  for (const [index, group] of groups.entries()) {
    if (group.kind === 'people') {
      if (group.name !== undefined)
        rows.humanNames.push({ humanId: group.number, stringId: idNumber(group.name) });
      for (const recipe of group.palettes ?? []) rows.humanPalettes.push({ humanId: group.number, recipe });
    } else if (group.kind === 'buildings') {
      const kept = keptOf.get(group.number) ?? [];
      keptOf.delete(group.number);
      inSourceOrder(
        group.trades ?? [],
        kept,
        (trade, at) => {
          const where = `groups.${index}.trades.${at}`;
          rows.tradeAgreements.push({
            missionId: group.number,
            giveGood: names.good(trade.give, `${where}.give`),
            giveAmount: trade.giveAmount,
            takeGood: names.good(trade.take, `${where}.take`),
            takeAmount: trade.takeAmount,
          });
        },
        read,
      );
    }
  }
  for (const lines of keptOf.values()) for (const line of lines) read(line);
}

/**
 * How many trade agreements the map hands the game: every trade of its groups of buildings, and each
 * kept `tradeagreement` line the game's reader makes a row of (a line short of its five numbers it
 * skips).
 */
export function tradeAgreementCount(document: ScriptDocument): number {
  const typed = document.groups.reduce(
    (sum, group) => sum + (group.kind === 'buildings' ? (group.trades?.length ?? 0) : 0),
    0,
  );
  const rows = emptyScriptRows();
  const kept = document.unparsed.filter((line) => line.section === TRADES_SECTION);
  foldScriptSection(rows, TRADES_SECTION, kept, decimalCode);
  return typed + rows.tradeAgreements.length;
}

/** A skipped rule: one that does nothing, so every other rule keeps its index. */
const SKIPPED_RULE: LoweredRule = {
  descriptionStringId: NO_GOAL_TEXT,
  active: false,
  visible: false,
  successfullIf: 0,
  goals: [],
  results: [],
  other: [],
};

function lowerRule(scope: LineScope, rule: Rule, index: number, where: string): LoweredRule {
  if (rule.skip === true) return SKIPPED_RULE;
  const header = (key: string): string | undefined =>
    rule.unparsed?.find((line) => line.key === key)?.values[0];
  const label = rule.label ?? header(LABEL_KEY);
  const goalText = rule.goalText === undefined ? safeInt(header(GOAL_TEXT_KEY)) : idNumber(rule.goalText);
  const results = rule.actions.map((line, at) => lowerResult(scope, line, `${where}.actions.${at}`));
  // A repeating rule ends on switching itself on again.
  if (rule.repeat === true) results.push({ opcode: 'ActivateMission', missionIndex: index });
  return {
    ...(label === undefined ? {} : { debugName: label }),
    descriptionStringId: goalText ?? NO_GOAL_TEXT,
    active: rule.active,
    visible: rule.visible,
    successfullIf: RULE_REQUIREMENTS.indexOf(rule.require),
    goals: rule.conditions.map((line, at) => lowerGoal(scope, line, `${where}.conditions.${at}`)),
    results,
    other: (rule.unparsed ?? [])
      .filter(({ key }) => key !== LABEL_KEY && key !== GOAL_TEXT_KEY)
      .map(({ key, values }) => ({ key, values: [...values] })),
  };
}

/** Reads a row kept as a line back into `rows` as the original's reader reads its section; a line of
 *  a section that is none of the script's stays a line. */
function readKeptLine(rows: ScriptRows, { section, key, values }: Omit<RawSection, 'at'>): void {
  const line: MapSectionLine = { section, key, values: [...values] };
  if (!foldScriptSection(rows, section, [line], decimalCode)) rows.misc.push(line);
}

/**
 * A script document as the world build reads it: the roster, relations, lobby, goals, start rows and
 * computer programs with names as type ids, every rule as a `[MissionData]` trigger whose lines are
 * the goals and results the game runs, each field under the parameter it stands for, and the units as
 * authored placements. The lines the
 * document keeps unparsed are read back as the original's reader reads them, after the typed rows
 * of their section: a computer seat's and the script's `aidata` lines into the seats' programs, any
 * other into its row, and what makes no row into `misc`. A rule header its fields could not hold
 * lowers from the rule's `unparsed`. Throws `ScriptNotLowered` for an empty field, an id that names nothing, a repeated id and a
 * name `content` lacks.
 */
export function lowerScript(
  document: ScriptDocument,
  content: LoweringRows,
  surroundings: ScriptSurroundings = {},
): LoweredScript {
  const names = loweringNames(content);
  const rows = emptyScriptRows();
  const placed = new Set(
    document.unparsed.filter((line) => line.at !== undefined && ORDERED_SECTIONS.has(line.section)),
  );
  const keptOf = (section: string) => [...placed].filter((line) => line.section === section);
  lowerRoster(document, names, surroundings.texts, rows, keptOf);
  lowerGroupRows(document.groups, names, rows, keptOf(TRADES_SECTION));

  const rules = document.folders.flatMap((folder) => folder.rules);
  const groups = byId(document.groups, 'groups');
  const scope: LineScope = {
    places: byId(document.places, 'places'),
    groups,
    rules: new Map([...byId(rules, 'rules').keys()].map((id, index) => [id, index])),
    signals: byId(document.signals, 'signals'),
    tributes: byId(document.tributes, 'tributes'),
    subMaps: surroundings.subMaps ?? [],
  };
  const missions = rules.map((rule, index) => lowerRule(scope, rule, index, `rules.${rule.id}`));

  for (const [index, seat] of document.computer.entries()) {
    // The seat's tasks run in their order, so a task kept as a line is read at its place.
    const { tasks, ...program } = lowerComputerSeat(scope, names, seat, `computer.${index}`);
    const row = { ...program, tasks: [] as typeof tasks };
    rows.ai.push(row);
    inSourceOrder(
      tasks,
      seat.unparsed,
      (task) => row.tasks.push(task),
      ({ key, values }) => readKeptLine(rows, { section: AI_SECTION, key, values }),
    );
  }
  for (const line of document.lobby?.unparsed ?? []) readKeptLine(rows, line);
  for (const line of document.unparsed) if (!placed.has(line)) readKeptLine(rows, line);

  const modules = lowerModules(document.modules);
  const { seats: _seats, permissions, multiplayer, multiplayerGoals, ...lowered } = rows;
  return {
    script: {
      ...lowered,
      ...(permissions.length === 0 ? {} : { permissions }),
      ...(multiplayer === undefined ? {} : { multiplayer }),
      ...(multiplayerGoals === undefined ? {} : { multiplayerGoals }),
      missions,
      ...(modules === undefined ? {} : { modules }),
    },
    entities: lowerUnits(document.units, document.families, groups, names),
  };
}
