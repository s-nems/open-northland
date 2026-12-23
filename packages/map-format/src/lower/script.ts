import type {
  ContentNameAliases,
  MapText,
  MissionButton,
  MissionQuestion,
  TerrainEntities,
} from '@open-northland/data';
import {
  emptyScriptRows,
  type LoweredMapScript,
  type LoweredRule,
  MAP_SPECIAL_ITEM_NO_PARAM,
  PLAYER_COLOR_NAMES,
  peopleOnSeat,
  type ScriptRows,
} from '@open-northland/data';
import { CONTENT_NAME_ALIASES, currentScript } from '../content/aliases.js';
import { idNumber } from '../ids.js';
import {
  BAN_ROW_KINDS,
  type Ban,
  type Button,
  NO_OBJECTIVE,
  PAPER_KIND_CODES,
  type Paper,
  type Question,
  RELATION_FLAG_ROW_KINDS,
  RULE_REQUIREMENTS,
  type Rule,
  type ScriptDocument,
  SEAT_LINE_KEYS,
  SEAT_PLAYER_TYPES,
  type SeatTribe,
  type SharedCounter,
  seatTribes,
  VICTORY_ROW_KINDS,
} from '../script/document.js';
import { movedPlaces } from '../script/places.js';
import { ownerSeats, THIS_SEAT } from '../script/seats.js';
import type { TextsDocument } from '../texts/document.js';
import { lowerComputerSeat } from './computer.js';
import { type LineScope, lowerGoal, lowerResults } from './lines.js';
import { type LoweringNames, type LoweringRows, loweringNames } from './names.js';
import { named, ScriptNotLowered } from './refusal.js';
import { type RunRule, type SeatScopes, seatScopes } from './seats.js';
import { lowerUnits } from './units.js';

/** What a script document is lowered beside: the map's other documents. */
export interface ScriptSurroundings {
  /** The texts of the map's texts document, which a seat's name is read from; none names no seat. */
  readonly texts?: TextsDocument['texts'];
  /** The ids of the map's sub-maps, in the order of its meta document. */
  readonly subMaps?: readonly string[];
  /** The ids of the map's recordings (`recordingIds`); none when the script names none. */
  readonly recordings?: readonly string[];
  /** The ids of the map's films (`filmIds`); none when the script names none. */
  readonly films?: readonly string[];
  /** The script is the main one of a map its meta document lists for multiplayer
   *  (`listedForMultiplayer`): it lowers a lobby table, the lobby document's or an empty one. */
  readonly multiplayer?: boolean;
  /** The counters the map's main script shares, beside a sub-map's script; a main script's are its own
   *  document's. */
  readonly sharedCounters?: readonly SharedCounter[];
}

/** A script document as the world build reads it. */
export interface LoweredScript {
  readonly script: LoweredMapScript;
  /** The authored placements, each kind in the order of the document's units. */
  readonly entities: TerrainEntities;
}

/** A button as the game runs it: its texts by their string ids, the rest said outright. */
function lowerButton(button: Button, index: number, names: LoweringNames): MissionButton {
  const { text, hint, icon, pinned, once, cooldownSeconds, shownAtStart, cost } = button;
  return {
    stringId: idNumber(text),
    ...(hint === undefined ? {} : { hintStringId: idNumber(hint) }),
    icon,
    pinned: pinned === true,
    once: once === true,
    cooldownSeconds: cooldownSeconds ?? 0,
    ...(shownAtStart === true ? { shownAtStart } : {}),
    ...(cost === undefined
      ? {}
      : {
          cost: cost.map(({ good, amount }, at) => ({
            good: names.good(good, `buttons.${index}.cost.${at}.good`),
            amount,
          })),
        }),
  };
}

/** A question as the game runs it: its texts by their string ids, the computer's answer by its place. */
function lowerQuestion({ title, text, picture, answers, computerAnswer }: Question): MissionQuestion {
  return {
    titleStringId: idNumber(title),
    ...(text === undefined ? {} : { textStringId: idNumber(text) }),
    ...(picture === undefined ? {} : { picture }),
    answers: answers.map((answer) => ({
      stringId: idNumber(answer.text),
      ...(answer.icon === undefined ? {} : { icon: answer.icon }),
    })),
    ...(computerAnswer === undefined ? {} : { computerAnswer: computerAnswer - 1 }),
  };
}

/** One list for every script without any, so a kept lowering sees the same surroundings. */
const NO_SHARED_COUNTERS: readonly SharedCounter[] = [];

/** The script section a seat's name and flag lines are written in. */
const SEAT_LINE_SECTION = 'playermisc';

/** A text of the texts document as a map text; undefined for a record without a language. */
function textOf(texts: TextsDocument['texts'] | undefined, id: string): MapText | undefined {
  const text = texts?.[id as keyof TextsDocument['texts']];
  return text === undefined || Object.keys(text).length === 0 ? undefined : text;
}

function lowerRoster(
  document: ScriptDocument,
  names: LoweringNames,
  seatTribe: SeatTribe,
  { texts, multiplayer }: ScriptSurroundings,
  rows: ScriptRows,
): void {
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
      type: SEAT_PLAYER_TYPES[entry.control],
      tribeId: names.seatTribe(entry.tribe, `seats.${index}.tribe`),
      colorId: PLAYER_COLOR_NAMES.indexOf(entry.color),
      ...(name === undefined ? {} : { name }),
    });
    if (entry.name !== undefined) seatLine(SEAT_LINE_KEYS.name, seat, idNumber(entry.name));
    if (entry.shortName !== undefined) seatLine(SEAT_LINE_KEYS.shortName, seat, idNumber(entry.shortName));
    if (entry.neverDies === true) seatLine(SEAT_LINE_KEYS.neverDies, seat);
  }
  for (const { from, to, stance } of document.relations) rows.diplomacy.push({ from, to, state: stance });
  for (const { kind, a, b } of document.relationFlags)
    rows.relationFlags.push({ kind: RELATION_FLAG_ROW_KINDS[kind], a, b });

  if (multiplayer === true) {
    const { offers = [], hidden = [], fixedColors } = document.lobby ?? {};
    rows.multiplayer = {
      slotOptions: offers.map(({ seat, allowed, noIdle }) => ({
        player: seat,
        allowed: allowed.map((control) => SEAT_PLAYER_TYPES[control]),
        ...(noIdle === true ? { noIdle } : {}),
      })),
      hiddenSlots: [...hidden],
      ...(fixedColors === true ? { fixedColors: true } : {}),
      other: [],
    };
  }
  if (document.victory.length > 0) {
    rows.multiplayerGoals = document.victory.map((row, index) => {
      if (row.kind === 'inhabitants')
        return { kind: 'inhabitants', count: row.count, soldiers: row.soldiers === true };
      if (row.kind !== 'goods') return { kind: VICTORY_ROW_KINDS[row.kind] };
      return {
        kind: 'goods',
        goods: row.goods.map(({ good, amount }, at) => ({
          good: names.good(good, `victory.${index}.goods.${at}.good`),
          amount,
        })),
      };
    });
  }

  const { papers, bans, weather } = document.start;
  for (const [index, paper] of papers.entries()) {
    const param = paperParam(names, paper, `start.papers.${index}`);
    rows.specialItems.push({ player: paper.seat, kind: PAPER_KIND_CODES[paper.kind], param });
  }
  for (const [index, ban] of bans.entries()) {
    const where = `start.bans.${index}`;
    const tribe = peopleOnSeat(ban.tribe, seatTribe(ban.seat));
    if (tribe === undefined) throw new ScriptNotLowered('danglingReference', `${where}.seat`);
    for (const typeId of bannedTypes(names, ban, where)) {
      rows.permissions.push({
        player: ban.seat,
        tribe: names.seatTribe(tribe, `${where}.tribe`),
        kind: BAN_ROW_KINDS[ban.kind],
        typeId,
        allowed: false,
      });
    }
  }
  for (const { kind, min, max, density } of weather) rows.weather.push({ weather: kind, min, max, density });
}

/** The type ids a ban names: its house type or good, or the job of its profession, offered by the
 *  people or not. */
function bannedTypes(names: LoweringNames, ban: Ban, where: string): number[] {
  switch (ban.kind) {
    case 'profession': {
      const { profession, hero, stage, sex } = ban;
      return [names.job(names.identity({ profession, hero, stage, sex }, where), where)];
    }
    case 'houseType':
      return [names.houseType(ban.houseType, `${where}.houseType`)];
    case 'good':
      return [names.good(ban.good, `${where}.good`)];
  }
}

/** The game's parameter of a starting paper: the type id of the house, job or good it names, or the
 *  code of none. */
function paperParam(names: LoweringNames, paper: Paper, where: string): number {
  if ('houseType' in paper) return names.houseType(paper.houseType, `${where}.houseType`);
  if ('profession' in paper) {
    const { seat: _seat, kind: _kind, ...identity } = paper;
    return names.job(names.identity(identity, where), where);
  }
  if ('good' in paper) return names.good(paper.good, `${where}.good`);
  return MAP_SPECIAL_ITEM_NO_PARAM;
}

/** The names, palettes and trades the groups carry, as the rows of their sections. */
function lowerGroupRows(groups: SeatScopes['groups'], names: LoweringNames, rows: ScriptRows): void {
  for (const { group, at: index } of groups) {
    if (group.kind === 'people') {
      const humanId = idNumber(group.id);
      if (group.name !== undefined) rows.humanNames.push({ humanId, stringId: idNumber(group.name) });
      for (const recipe of group.palettes ?? []) rows.humanPalettes.push({ humanId, recipe });
    } else if (group.kind === 'buildings') {
      for (const [at, { give, take }] of (group.trades ?? []).entries()) {
        const where = `groups.${index}.trades.${at}`;
        rows.tradeAgreements.push({
          missionId: idNumber(group.id),
          giveGood: names.good(give.good, `${where}.give.good`),
          giveAmount: give.amount,
          takeGood: names.good(take.good, `${where}.take.good`),
          takeAmount: take.amount,
        });
      }
    }
  }
}

/** How many trade agreements the map hands the game: every trade of its groups of buildings, once for
 *  each seat that has one of a group each seat has one of. */
export function tradeAgreementCount(document: ScriptDocument): number {
  const owners = Math.max(1, ownerSeats(document).length);
  return document.groups.reduce((sum, group) => {
    if (group.kind !== 'buildings') return sum;
    return sum + (group.trades?.length ?? 0) * (group.perSeat === true ? owners : 1);
  }, 0);
}

/** A skipped rule: one that does nothing, so every other rule keeps its index. It asks for any of no
 *  conditions, so it never holds for a rule that reads it and never fires when switched on. */
const SKIPPED_RULE: LoweredRule = {
  descriptionStringId: NO_OBJECTIVE,
  active: false,
  visible: false,
  successfullIf: RULE_REQUIREMENTS.indexOf('any'),
  goals: [],
  results: [],
  other: [],
};

function lowerRule(scope: LineScope, rule: Rule, index: number, where: string): LoweredRule {
  if (rule.skip === true) return SKIPPED_RULE;
  const results = rule.actions.flatMap((line, at) => lowerResults(scope, line, `${where}.actions.${at}`));
  // A repeating rule ends on switching itself on again.
  if (rule.repeat === true) results.push({ opcode: 'ActivateMission', missionIndex: index });
  return {
    ...(rule.label === undefined ? {} : { debugName: rule.label }),
    descriptionStringId: rule.objective === undefined ? NO_OBJECTIVE : idNumber(rule.objective),
    ...(rule.objectiveCounter === undefined
      ? {}
      : { descriptionCounter: named(scope.counters, rule.objectiveCounter, `${where}.objectiveCounter`) }),
    ...(rule.objectiveCountdown === undefined
      ? {}
      : { descriptionCountdown: rule.objectiveCountdown.seconds }),
    ...(rule.objectiveSeat === undefined
      ? {}
      : { descriptionPlayer: objectiveSeat(scope, rule.objectiveSeat, `${where}.objectiveSeat`) }),
    active: rule.active === true,
    visible: rule.visible === true,
    successfullIf: RULE_REQUIREMENTS.indexOf(rule.require),
    goals: rule.conditions.map((line, at) => lowerGoal(scope, line, `${where}.conditions.${at}`)),
    results,
    other: [],
  };
}

/** The seat a rule's objective is listed for: of a rule for each seat, the seat it runs for. */
function objectiveSeat(scope: LineScope, seat: NonNullable<Rule['objectiveSeat']>, where: string): number {
  if (seat !== THIS_SEAT) return seat;
  if (scope.seat === undefined) throw new ScriptNotLowered('noSeat', where);
  return scope.seat;
}

/** Every rule the game runs lowered in the scope of its seat, a rule `kept` holds lowered beside
 *  the same surroundings and at the same index taken as it was. */
function lowerRules(
  players: SeatScopes,
  document: ScriptDocument,
  names: LoweringNames,
  shared: readonly SharedCounter[],
  { subMaps = [], recordings = [], films = [] }: ScriptSurroundings,
  kept: KeptLowering | null,
): LoweredRule[] {
  const lowered = ({ rule, seat }: RunRule, index: number) =>
    lowerRule(players.scopeOf(seat), rule, index, `rules.${rule.id}`);
  if (kept === null) return players.run.map(lowered);
  const { places, groups, counters, signals, tributes, buttons, questions, seats } = document;
  const beside: RuleSurroundings = {
    held: [places, groups, shared, counters, signals, tributes, buttons, questions, seats, names],
    listed: [
      subMaps,
      recordings,
      films,
      players.run.map(({ rule, seat }) => `${rule.id} ${seat}`),
      // The seats that have one of a thing each seat has one of, which the units placed decide too.
      ownerSeats(document).map(String),
      [...movedPlaces(document)],
    ],
  };
  if (!sameSurroundings(kept.beside, beside)) kept.rules = new WeakMap();
  // Set once every rule lowered: a refused lowering keeps nothing of the surroundings it read.
  kept.beside = null;
  const missions = players.run.map((run, index) => {
    const held = kept.rules.get(run.rule)?.get(run.seat);
    if (held?.index === index) return held.lowered;
    const mission = lowered(run, index);
    const copies = kept.rules.get(run.rule) ?? new Map();
    kept.rules.set(run.rule, copies.set(run.seat, { index, lowered: mission }));
    return mission;
  });
  kept.beside = beside;
  return missions;
}

/**
 * A script document as the world build reads it: the roster, relations, lobby, victory table, start
 * rows and computer programs with names as type ids, every rule as a `[MissionData]` trigger whose
 * lines are the goals and results the game runs, each field under the parameter it stands for, and the
 * units as authored placements. A person, a monster, a figure and an identity lower to the tribe and
 * job `content` plays each as, one that names no tribe as of the people of its seat. Throws
 * `ScriptNotLowered` for an empty field, an id that names nothing, a repeated id, a figure of no
 * people on a seat the roster lacks, a name `content` lacks and a building it has no look for.
 */
export function lowerScript(
  stored: ScriptDocument,
  content: LoweringRows,
  surroundings: ScriptSurroundings = {},
  aliases: ContentNameAliases = CONTENT_NAME_ALIASES,
): LoweredScript {
  return lowerKept(stored, content, surroundings, aliases, null);
}

/** {@link lowerScript} of a script document after another: equal to a whole lowering, of the rules
 *  only those that changed or moved, while what a rule reads beside it stays. */
export type ScriptLowerer = (
  stored: ScriptDocument,
  content: LoweringRows,
  surroundings?: ScriptSurroundings,
) => LoweredScript;

/** What a {@link ScriptLowerer} keeps of the lowering before. */
interface KeptLowering {
  names: { readonly content: LoweringRows; readonly names: LoweringNames } | null;
  /** What the rules were lowered beside, which they are kept for. */
  beside: RuleSurroundings | null;
  /** Each rule document lowered beside it, by the seat it ran for and its index then. */
  rules: WeakMap<Rule, Map<number | null, { readonly index: number; readonly lowered: LoweredRule }>>;
}

/** What a rule's lowering reads besides the rule itself. */
interface RuleSurroundings {
  /** Documents and the names, by identity. */
  readonly held: readonly unknown[];
  /** The sub-maps, the recordings, the films, the rules in run order with their seats and the
   *  places rules move, by value. */
  readonly listed: readonly (readonly string[])[];
}

function sameSurroundings(a: RuleSurroundings | null, b: RuleSurroundings): boolean {
  if (a === null) return false;
  const sameList = (x: readonly string[] | undefined, y: readonly string[]): boolean =>
    x !== undefined && x.length === y.length && x.every((value, at) => value === y[at]);
  return (
    a.held.every((value, at) => value === b.held[at]) &&
    a.listed.every((list, at) => sameList(list, b.listed[at] ?? []))
  );
}

/** A {@link ScriptLowerer}: the script documents it lowers are read as immutable, as the editor's are. */
export function createScriptLowerer(aliases: ContentNameAliases = CONTENT_NAME_ALIASES): ScriptLowerer {
  const kept: KeptLowering = { names: null, beside: null, rules: new WeakMap() };
  return (stored, content, surroundings = {}) => lowerKept(stored, content, surroundings, aliases, kept);
}

function lowerKept(
  stored: ScriptDocument,
  content: LoweringRows,
  surroundings: ScriptSurroundings,
  aliases: ContentNameAliases,
  kept: KeptLowering | null,
): LoweredScript {
  const document = currentScript(stored, aliases);
  const names = kept?.names?.content === content ? kept.names.names : loweringNames(content);
  if (kept !== null) kept.names = { content, names };
  const rows = emptyScriptRows();
  const seatTribe = seatTribes(document);
  lowerRoster(document, names, seatTribe, surroundings, rows);

  // The shared ones stand first in every script of the map, so each holds them at the same places.
  const shared =
    (document.header.subMap === undefined ? document.sharedCounters : surroundings.sharedCounters) ??
    NO_SHARED_COUNTERS;
  const players = seatScopes(document, shared, {
    subMaps: surroundings.subMaps ?? [],
    recordings: surroundings.recordings ?? [],
    films: surroundings.films ?? [],
    building: names.building,
    isMonster: names.isMonster,
    figure: names.figure,
    identity: names.identity,
    professionJob: names.professionJob,
    seatTribe,
  });
  const { counters } = players;
  lowerGroupRows(players.groups, names, rows);
  const missions = lowerRules(players, document, names, shared, surroundings, kept);

  // A plan names what its own seat has of the things each seat has one of.
  for (const [index, seat] of document.computer.entries()) {
    const scope = players.scopeOf(seat.seat);
    rows.ai.push(lowerComputerSeat(scope, names, seat, seatTribe(seat.seat), `computer.${index}`));
  }

  // A sub-map starts where the map that opened it stands, so only the main script offers a choice.
  const options =
    document.header.subMap !== undefined
      ? []
      : counters.flatMap(({ id, option }, index) =>
          option === undefined
            ? []
            : [{ counter: id, index, values: option.choices.map(({ value }) => value) }],
        );
  const { seats: _seats, permissions, multiplayer, multiplayerGoals, ...lowered } = rows;
  return {
    script: {
      ...lowered,
      ...(permissions.length === 0 ? {} : { permissions }),
      ...(multiplayer === undefined ? {} : { multiplayer }),
      ...(multiplayerGoals === undefined ? {} : { multiplayerGoals }),
      missions,
      ...(counters.length === 0 ? {} : { counters: counters.map((counter) => counter.start) }),
      ...(shared.length === 0 ? {} : { sharedCounters: shared.length }),
      ...(options.length === 0 ? {} : { options }),
      ...(document.buttons === undefined
        ? {}
        : { buttons: document.buttons.map((button, index) => lowerButton(button, index, names)) }),
      ...(document.questions === undefined ? {} : { questions: document.questions.map(lowerQuestion) }),
    },
    entities: lowerUnits(document.units, document.families, players.unitGroup, names, seatTribe),
  };
}
