/** Why a goal or result line is kept as a raw line, which the game decodes as it does today. */
export type RawLineReason =
  /** Its opcode is in neither table. */
  | 'unknownOpcode'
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
  /** A slot reading buildings names the number of an animals group. */
  | 'groupOfOtherKind';

/** Why a source row is kept in an `unparsed` list instead of its typed place; it lowers back as it
 *  was, so none of them changes play. */
export type UnparsedReason =
  /** A line of a script section no reader decodes. */
  | 'undecodedLine'
  /** A row naming a seat past 15, and the program of such a seat. */
  | 'seatPastSeats'
  /** A row naming a tribe, job, house type or good no slug of the content stands for. */
  | 'nameWithoutRecord'
  /** A row with a number outside its stored field's range. */
  | 'valueOutOfRange'
  /** A relation or lock of a seat with itself. */
  | 'pairOfOneSeat'
  /** A trade on the number of an animals group. */
  | 'groupOfOtherKind'
  /** A second `OnExternal` line for a slot of a computer seat: the game reads its raised flag. */
  | 'externalOfRepeatedSlot'
  /** A rule's `debuginfo` longer than a label. */
  | 'labelTooLong'
  /** A rule header value the rule's fields cannot hold. */
  | 'ruleHeaderOutOfRange';

/** Why a source row is left out of the document. Each is without effect on play, for the reason its
 *  line gives. */
export type DropReason =
  /** A name line for a seat the roster lacks: the game names only the seats of the roster. */
  | 'nameOfUnlistedSeat'
  /** A row written again: the game keeps one row per seat, pair, lock or number, and that one is
   *  stored. */
  | 'repeatedRow'
  /** A second condition line for a slot of a computer seat: the game keeps the first. */
  | 'repeatedConditionSlot'
  /** A placement whose name the game joins to no record: the world build skips it. */
  | 'unitNameUnresolved'
  /** A placement outside the map: the world build skips it. */
  | 'unitOffMap'
  /** A building on a node an earlier building stands on: the world build skips it. */
  | 'buildingOnTakenNode'
  /** A vehicle or signpost of a player that is no seat: the world build skips it. */
  | 'unitOfNoSeat'
  /** A stocked or gathered good the game joins to no record: the world build drops the good and
   *  keeps the unit. */
  | 'unitDetailUnresolved'
  /** An attachment or crew place naming no placed building or vehicle, which the world build drops,
   *  and a family link whose node no placed person stands on, which links nobody. */
  | 'linkToNothing'
  /** A line nothing reads, past the lines an `unparsed` list holds. */
  | 'unreadLinePastCap'
  /** The tokens of a line past the tokens a kept line holds: no reader of the game reads that far. */
  | 'unreadTokensCut';

/** What a typed row holds differently from its source. Only `ruleNeverHolds` can change play. */
export type ChangeKind =
  /** A line with fewer or more tokens than its opcode reads: missing ones read 0, surplus ones go. */
  | 'tokenCount'
  /** An `ExploreArea` with a zero in its point or range, which reveals the whole map. */
  | 'wholeMap'
  /** A spawn line, task or placement of a unit the content plays as another tribe and trade. */
  | 'legacyUnit'
  /** A self-activation as a rule's last action, stored as `repeat`. */
  | 'repeat'
  /** A rule whose `successfullif` is none of 0..3, which never holds in the game: stored as a rule
   *  that needs every condition and one more that no match reaches (`NEVER_SECONDS`). */
  | 'ruleNeverHolds'
  /** A `not` or `either` condition with more slots than the game reads. */
  | 'surplusConditionSlots'
  /** A combinator or a condition reference the game never holds, stored as `never`. */
  | 'neverHolds'
  /** A unit of a player that is neither a seat nor 20, stored as `wild`: the game gives neither an
   *  owner. */
  | 'ownerless';

/** How the lift of one script went: what it kept raw, kept verbatim, left out and changed, by reason. */
export interface ScriptLiftReport {
  /** How many placements the source holds; each became a unit or was left out as a unit. */
  readonly sourceUnits: number;
  readonly rawLines: Readonly<Partial<Record<RawLineReason, number>>>;
  readonly unparsed: Readonly<Partial<Record<UnparsedReason, number>>>;
  readonly dropped: Readonly<Partial<Record<DropReason, number>>>;
  readonly changed: Readonly<Partial<Record<ChangeKind, number>>>;
}

/** A source value the document cannot store, with the reason its line or row is kept raw for. */
export class Unstorable extends Error {
  constructor(readonly reason: RawLineReason) {
    super(reason);
  }
}

/**
 * A script no document holds, though the game may play it: something the game reads is past a list's
 * cap or outside a field's range, and no raw line or `unparsed` row can keep it. The map is not
 * converted.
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
  private readonly rawLines: Partial<Record<RawLineReason, number>> = {};
  private readonly unparsedRows: Partial<Record<UnparsedReason, number>> = {};
  private readonly droppedRows: Partial<Record<DropReason, number>> = {};
  private readonly changedRows: Partial<Record<ChangeKind, number>> = {};
  private lastRaw: RawLineReason | null = null;

  raw(reason: RawLineReason): void {
    this.rawLines[reason] = (this.rawLines[reason] ?? 0) + 1;
    this.lastRaw = reason;
  }

  /** Why the last line kept raw was kept; null before any was. */
  lastRawReason(): RawLineReason | null {
    return this.lastRaw;
  }

  unparsed(reason: UnparsedReason, count = 1): void {
    if (count > 0) this.unparsedRows[reason] = (this.unparsedRows[reason] ?? 0) + count;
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
      rawLines: { ...this.rawLines },
      unparsed: { ...this.unparsedRows },
      dropped: { ...this.droppedRows },
      changed: { ...this.changedRows },
    };
  }
}

/** The reasons that lose nothing an author wrote: a line nothing reads kept as written, a row
 *  written twice stored once, a pair of one seat kept. They are counted and warn of nothing. */
const SILENT_REASONS: ReadonlySet<string> = new Set<UnparsedReason | DropReason>([
  'undecodedLine',
  'repeatedRow',
  'pairOfOneSeat',
]);
/** The changes of form an author must hear of, since they can change play. */
const TOLD_CHANGES: ReadonlySet<string> = new Set<ChangeKind>(['ruleNeverHolds']);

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

/** One warning per kind of loss of `report`, naming each reason with its count. What only changed
 *  form without a change in play warns of nothing. */
export function liftWarnings(report: ScriptLiftReport): string[] {
  return [
    ...warning('script lines kept as raw lines', report.rawLines),
    ...warning('script rows kept unparsed', report.unparsed),
    ...warning('script rows left out', report.dropped),
    ...warning('script rows changed', report.changed, (kind) => TOLD_CHANGES.has(kind)),
  ];
}
