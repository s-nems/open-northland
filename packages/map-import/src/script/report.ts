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

/** Why a source row is kept verbatim in an `unparsed` list instead of its typed place. */
export type UnparsedReason =
  /** A line of a script section no reader decodes. */
  | 'undecodedLine'
  /** A roster, relation, lock, paper or permission row naming a seat past 15. */
  | 'seatPastSeats'
  /** A row naming a tribe, job, house type or good the content has no record for. */
  | 'nameWithoutRecord'
  /** A row with a number outside its stored field's range. */
  | 'valueOutOfRange'
  /** A rule's `debuginfo` longer than a label. */
  | 'labelTooLong'
  /** A rule header value the rule's fields cannot hold. */
  | 'ruleHeaderOutOfRange';

/** Why a source row is left out of the document. None of them changes play. */
export type DropReason =
  /** A name line for a seat the roster lacks, which the game skips. */
  | 'nameOfUnlistedSeat'
  /** A seat name, a relation or a lock written again; the row the game keeps is stored. */
  | 'repeatedRow'
  /** A relation or lock of a seat with itself. */
  | 'pairOfOneSeat'
  /** A second condition line for a slot of a computer seat, of which the game keeps the first. */
  | 'repeatedConditionSlot'
  /** A condition or task of a computer seat with a value outside its stored field's range. */
  | 'computerRowOutOfRange'
  /** A computer program of a seat past 15. */
  | 'computerSeatPastSeats'
  /** A placement whose name joins to no record, which the world build skips. */
  | 'unitNameUnresolved'
  /** A placement outside the map, which the world build skips. */
  | 'unitOffMap'
  /** A building on a node an earlier building stands on, which the world build skips. */
  | 'buildingOnTakenNode'
  /** A vehicle or signpost of a player that is no seat, which the world build skips. */
  | 'unitOfNoSeat'
  /** A placement with a value outside its stored field's range. */
  | 'unitOutOfRange'
  /** A stock, experience or gathered-good entry of a placement that names no record or no amount. */
  | 'unitDetailUnresolved'
  /** An attachment or crew seat naming no placed building or vehicle, and a family link naming no
   *  placed person. */
  | 'linkToNothing'
  /** A name, palette or trade row for a group number the format cannot hold. */
  | 'groupRowOutOfRange';

/** What a typed row holds differently from its source, without a change in play. */
export type ChangeKind =
  /** A line with fewer or more tokens than its opcode reads: missing ones read 0, surplus ones go. */
  | 'tokenCount'
  /** An `ExploreArea` with a zero in its point or range, which reveals the whole map. */
  | 'wholeMap'
  /** A spawn line or task naming a unit the content plays as another tribe and trade. */
  | 'legacyUnit'
  /** A self-activation as a rule's last action, stored as `repeat`. */
  | 'repeat'
  /** A rule without a `successfullif` code the game knows, which never holds and is stored skipped. */
  | 'ruleNeverHolds'
  /** A `not` or `either` condition with more slots than the game reads. */
  | 'surplusConditionSlots'
  /** A combinator or a condition reference the game never holds, stored as `never`. */
  | 'neverHolds'
  /** A unit of a player that is neither a seat nor 20, stored as `wild`: the game gives it no owner. */
  | 'ownerless'
  /** An animal placed with the number of a buildings group, stored without a group. */
  | 'animalInBuildingsGroup';

/** How the lift of one script went: what it kept raw, kept verbatim, left out and changed, by reason. */
export interface ScriptLiftReport {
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

/** The counts of one lift, taken as it goes. */
export class LiftTally {
  private readonly rawLines: Partial<Record<RawLineReason, number>> = {};
  private readonly unparsedRows: Partial<Record<UnparsedReason, number>> = {};
  private readonly droppedRows: Partial<Record<DropReason, number>> = {};
  private readonly changedRows: Partial<Record<ChangeKind, number>> = {};

  raw(reason: RawLineReason): void {
    this.rawLines[reason] = (this.rawLines[reason] ?? 0) + 1;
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

  report(): ScriptLiftReport {
    return {
      rawLines: { ...this.rawLines },
      unparsed: { ...this.unparsedRows },
      dropped: { ...this.droppedRows },
      changed: { ...this.changedRows },
    };
  }
}

/** The reasons that lose nothing an author wrote: a line nothing reads kept as written, and a row
 *  written twice stored once. They are counted and warn of nothing. */
const SILENT_REASONS: ReadonlySet<string> = new Set<UnparsedReason | DropReason>([
  'undecodedLine',
  'repeatedRow',
  'pairOfOneSeat',
]);

/** `what`, then each reason of `counts` that is worth a warning with its count; none without one. */
function warning(what: string, counts: Readonly<Partial<Record<string, number>>>): string[] {
  const told = Object.entries(counts).filter(([reason]) => !SILENT_REASONS.has(reason));
  return told.length === 0
    ? []
    : [`${what}: ${told.map(([reason, count]) => `${reason} ${count}`).join(', ')}`];
}

/** One warning per kind of loss of `report`, naming each reason with its count. What only changed
 *  form warns of nothing. */
export function liftWarnings(report: ScriptLiftReport): string[] {
  return [
    ...warning('script lines kept as raw lines', report.rawLines),
    ...warning('script rows kept unparsed', report.unparsed),
    ...warning('script rows left out', report.dropped),
  ];
}
