/** Why a goal or result line has no typed line of its own, so the conversion resolves it. */
export type UntypedReason =
  /** Its opcode is in neither table. */
  | 'unknownOpcode'
  /** Its opcode is one the game does not run (`RESULTS_NOT_RUN`), which the format has no kind for. */
  | 'notRun'
  /** A content name in it joins to no record. */
  | 'nameUnresolved'
  /** A player token is neither a seat nor 20. */
  | 'playerNotASeat'
  /** It names a rule past the script. */
  | 'ruleOutOfScript'
  /** Its stance is neither a state name nor a code 1..3. */
  | 'stanceUnreadable'
  /** A value lies outside its stored field's range. */
  | 'valueOutOfRange'
  /** Its tribe and job are no person or monster a document names: a pair the tribe does not offer, an
   *  animal's tribe or a job no person has. */
  | 'figureNotPlayed';

/** Why a source row the game reads is left out: the typed form cannot hold it, so it may change play.
 *  No shipped map has one; each is counted and warned of. */
export type LostReason =
  /** A row naming a seat past 19, and the program of such a seat. */
  | 'seatPastSeats'
  /** A row naming a tribe, job, house type or good no slug of the content stands for. */
  | 'nameWithoutRecord'
  /** A ban of a record the content has but no slug leads back to, as when two records share one. */
  | 'nameUnfaithful'
  /** A row with a number outside its stored field's range. */
  | 'valueOutOfRange'
  /** A task making people, a paper or a ban of a tribe and job no document names: a pair the tribe
   *  does not offer, an animal's tribe or a job no person has. */
  | 'figureNotPlayed'
  /** Bans of some of a people's soldier jobs and not of all: a ban of the soldier bans every one. */
  | 'partialSoldierBan'
  /** A second `OnExternal` line for a slot of a computer seat: the game reads its raised flag. */
  | 'externalOfRepeatedSlot'
  /** A rule's `description` that is no text id. */
  | 'ruleHeaderOutOfRange'
  /** An `[allowedthings]` row that allows: the format holds bans. */
  | 'allowRow'
  /** A `goalwonwhengoods` row naming no goods, which every seat meets at once: a goods row holds one. */
  | 'goalOfNoGoods'
  /** A settler the world build places as a tribe and job no unit names: a job no person has (a
   *  vehicle's crew, an animal's age), a monster's tribe at a job none of its forms is, a soldier class
   *  his people binds no weapon to, or a tribe that is no people, monster or animal. */
  | 'unitNotPlayed'
  /** What the world build gives a placed settler of any tribe and a monster unit does not hold: a
   *  gathered good, a home, a work place, a vehicle, experience or a family. */
  | 'monsterDetail';

/** Why a source row is left out of the document. Each is without effect on play, for the reason its
 *  line gives, but a builder's attachment and a house in no building set, which the format does not
 *  hold. */
export type DropReason =
  /** A line no reader of the game decodes, of a script section or of a rule. */
  | 'undecodedLine'
  /** A name line for a seat the roster lacks: the game names only the seats of the roster. */
  | 'nameOfUnlistedSeat'
  /** A never-dies line for a seat the roster lacks: only a seat of the roster plays. */
  | 'flagOfUnlistedSeat'
  /** A relation or relation flag of a seat with itself, which the game asks for no pair. */
  | 'pairOfOneSeat'
  /** A relation or relation flag naming a player that is no seat: the game keeps both between seats
   *  only. */
  | 'relationOfNoSeat'
  /** A ban of a job, house type or good the content has no record of: nothing can be asked for it. */
  | 'banOfNothing'
  /** A row written again: the game keeps one row per seat, pair, lock or number, and that one is
   *  stored. */
  | 'repeatedRow'
  /** A second condition line for a slot of a computer seat: the game keeps the first. */
  | 'repeatedConditionSlot'
  /** A placement whose name the game joins to no record: the world build skips it. */
  | 'unitNameUnresolved'
  /** A building whose name the game joins to a house record no building set holds, which no document
   *  names. None in the shipped maps. */
  | 'houseInNoSet'
  /** A placement outside the map: the world build skips it. */
  | 'unitOffMap'
  /** A building on a node an earlier building stands on: the world build skips it. */
  | 'buildingOnTakenNode'
  /** A unit other than an animal of a player that is no seat: the world build skips it. */
  | 'unitOfNoSeat'
  /** A settler of an animal's tribe: the world build creates no person of one. */
  | 'unitOfAnimalTribe'
  /** A stocked or gathered good the game joins to no record: the world build drops the good and
   *  keeps the unit. */
  | 'unitDetailUnresolved'
  /** An attachment or crew place naming no placed building or vehicle, which the world build drops,
   *  and a family link whose node no placed person stands on, which links nobody. */
  | 'linkToNothing'
  /** An attachment of a role a later row of the person takes: the game keeps the last. */
  | 'repeatedRole'
  /** An attachment whose role column is none the game reads, which attaches nothing. */
  | 'linkOfNoRole'
  /** A home attachment to no home, or a work attachment to a home, which attaches nothing. */
  | 'linkUnfit'
  /** A builder's attachment to a construction site, which the format does not hold. */
  | 'builderLink'
  /** Experience on a track the game does not read: its training track, or past its last track. */
  | 'unreadExperience'
  /** A behavior mask outside the 32 bits the game reads: the unit stays without it. */
  | 'unreadBehaviorMask';

/** How many tokens of a resolved line its note names; a line of the corpus has at most seven. */
export const RESOLVED_LINE_TOKENS = 16;
/** How many resolved lines a report names one by one; every one is counted by reason. */
const RESOLVED_LINES_NAMED = 256;

/**
 * A source line no typed line holds, and what the conversion wrote for it. An action is left out: one
 * whose name the game does not know or does not run, or with a value it cannot act on (a player that
 * is no seat, a name of no record, a rule past the script, a number outside its field). A condition
 * stays, since a rule counts its conditions: `always` where the game always meets it (a name it does
 * not know, a wait for nothing of a group to be left, a count asked for none), `never` for any other,
 * which finds nothing with these values.
 */
export interface ResolvedLine {
  /** The rule's place in the script, from 0. */
  readonly rule: number;
  readonly list: 'conditions' | 'actions';
  /** The line's first {@link RESOLVED_LINE_TOKENS} tokens as written, its name first. */
  readonly tokens: readonly string[];
  readonly reason: UntypedReason;
  readonly became: 'dropped' | 'always' | 'never';
}

/** What a typed row holds differently from its source. Only `roundedTime`, `keptGroups` and
 *  `filmlessEnd` change play. */
export type ChangeKind =
  /** A line with fewer or more tokens than its opcode reads: missing ones read 0, surplus ones go. */
  | 'tokenCount'
  /** An `ExploreArea` with a zero in its point or range, which reveals the whole map. */
  | 'wholeMap'
  /** A spawn line, task or placement of a unit the content plays as another tribe and trade. */
  | 'legacyUnit'
  /** A self switch-on that no later switch-off of the rule follows, stored as `repeat`. */
  | 'repeat'
  /** A rule whose `successfullif` is none of 0..3, which never holds in the game: stored as requiring
   *  all of its conditions, a `never` condition among them. */
  | 'ruleNeverHolds'
  /** A counting condition asking for fewer than one, which the game still needs one match for:
   *  stored as asking for one. */
  | 'neededOne'
  /** A number past what the game reads of it, stored as the last value the game tells apart: a
   *  weather density, a landscape size, a negative count of a condition, a fight counter past full. */
  | 'clampedValue'
  /** A mask written as a negative number, stored as the unsigned number of the same bits. */
  | 'unsignedMask'
  /** A group number 0 on a line that makes or marks, stored as `none`; a marker sent to the origin,
   *  stored as `clear`; an animal handover of no limit, stored as `all`. */
  | 'namedForm'
  /** A vehicle or building count giving its matches group 12345, which no group id holds: stored as
   *  `keep`, so the matches stay in their groups instead of leaving them. */
  | 'keptGroups'
  /** An end with a film past the campaign's film slots, which play ends without a film: stored as
   *  `endMap`, which a person playing alone on past a verdict passes over, where the film's end leaves
   *  the map then too. */
  | 'filmlessEnd'
  /** A computer soldier count asking for none, which holds at once: stored as `always`. */
  | 'heldAtOnce'
  /** A `not` or `either` condition with more slots than the game reads. */
  | 'surplusConditionSlots'
  /** A combinator or a condition reference the game never holds, stored as `never`. */
  | 'neverHolds'
  /** An animal of a player that is neither a seat nor 20, stored as `wild`: the game gives neither an
   *  owner. */
  | 'ownerless'
  /** A computer condition's time between two whole seconds, stored as the nearer one: it runs up to
   *  half a second earlier or later. */
  | 'roundedTime'
  /** A rule's `debuginfo` longer than a label, cut to one: the player never sees it. */
  | 'labelCut'
  /** An animal spawned at an age that is neither the adult's nor the young one's job, stored as
   *  `adult`: the game spawns it grown. */
  | 'grownAnimal'
  /** A `FindPos` of a player past 15, stored as `always`: the game keeps no explored map of one. */
  | 'exploredAtOnce';

/** How the lift of one script went: what it resolved, lost, left out and changed, by reason. */
export interface ScriptLiftReport {
  /** How many placements the source holds, a folder's added people among them; each became a unit or
   *  was left out as a unit. */
  readonly sourceUnits: number;
  /** The goal and result lines no typed line holds, by reason, and the first of them one by one. */
  readonly untypedLines: Readonly<Partial<Record<UntypedReason, number>>>;
  readonly resolvedLines: readonly ResolvedLine[];
  readonly lost: Readonly<Partial<Record<LostReason, number>>>;
  readonly dropped: Readonly<Partial<Record<DropReason, number>>>;
  readonly changed: Readonly<Partial<Record<ChangeKind, number>>>;
}

/** A source value the document cannot store, with the reason its line or row has no typed form for. */
export class Unstorable extends Error {
  constructor(readonly reason: UntypedReason) {
    super(reason);
  }
}

/**
 * A script no document holds, though the game may play it: something the game reads is past a list's
 * cap. The map is not converted.
 */
export class ScriptRefused extends Error {
  constructor(what: string) {
    super(`script: the map makes no valid script document: ${what}`);
  }
}

/** Throws {@link ScriptRefused} when a list of `count` entries the game reads passes `max`. */
export function withinCap(count: number, max: number, what: string): void {
  if (count > max) throw new ScriptRefused(`${what} holds ${count} entries, more than ${max}`);
}

/** The counts of one lift, taken as it goes. */
export class LiftTally {
  private readonly untypedLines: Partial<Record<UntypedReason, number>> = {};
  private readonly resolvedLines: ResolvedLine[] = [];
  private readonly lostRows: Partial<Record<LostReason, number>> = {};
  private readonly droppedRows: Partial<Record<DropReason, number>> = {};
  private readonly changedRows: Partial<Record<ChangeKind, number>> = {};

  resolved(line: ResolvedLine): void {
    this.untypedLines[line.reason] = (this.untypedLines[line.reason] ?? 0) + 1;
    if (this.resolvedLines.length < RESOLVED_LINES_NAMED)
      this.resolvedLines.push({ ...line, tokens: line.tokens.slice(0, RESOLVED_LINE_TOKENS) });
  }

  lost(reason: LostReason, count = 1): void {
    if (count > 0) this.lostRows[reason] = (this.lostRows[reason] ?? 0) + count;
  }

  dropped(reason: DropReason, count = 1): void {
    if (count > 0) this.droppedRows[reason] = (this.droppedRows[reason] ?? 0) + count;
  }

  changed(kind: ChangeKind, count = 1): void {
    if (count > 0) this.changedRows[kind] = (this.changedRows[kind] ?? 0) + count;
  }

  report(sourceUnits: number): ScriptLiftReport {
    return {
      sourceUnits,
      untypedLines: { ...this.untypedLines },
      resolvedLines: [...this.resolvedLines],
      lost: { ...this.lostRows },
      dropped: { ...this.droppedRows },
      changed: { ...this.changedRows },
    };
  }
}

/** The reasons that lose nothing an author meant: a line nothing reads, a row written twice stored
 *  once, a pair of one seat. They are counted and warn of nothing. */
const SILENT_REASONS: ReadonlySet<string> = new Set<DropReason>([
  'undecodedLine',
  'repeatedRow',
  'pairOfOneSeat',
]);
/** The changes of form an author must hear of, since they change play. */
const TOLD_CHANGES: ReadonlySet<string> = new Set<ChangeKind>(['roundedTime']);

/** `what`, then each reason of `counts` that `told` picks with its count; none without one. */
function warning(
  what: string,
  counts: Readonly<Partial<Record<string, number>>>,
  told: (reason: string) => boolean = (reason) => !SILENT_REASONS.has(reason),
): string[] {
  const named = Object.entries(counts).filter(([reason]) => told(reason));
  return named.length === 0
    ? []
    : [`${what}: ${named.map(([reason, count]) => `${reason} ${count}`).join(', ')}`];
}

/** One warning per kind of loss of `report`, naming each reason with its count, one per resolved line
 *  it names, and one of the changes that change play. What only changed form warns of nothing. */
export function liftWarnings(report: ScriptLiftReport): string[] {
  return [
    ...warning('script lines no typed line holds', report.untypedLines),
    ...report.resolvedLines.map(
      ({ rule, list, tokens, reason, became }) =>
        `rule ${rule}, ${list}: ${JSON.stringify(tokens)} (${reason}) ${became === 'dropped' ? 'left out' : `stored as ${became}`}`,
    ),
    ...warning('script rows the format cannot hold, left out', report.lost),
    ...warning('script rows left out', report.dropped),
    ...warning('script rows changed', report.changed, (kind) => TOLD_CHANGES.has(kind)),
  ];
}
