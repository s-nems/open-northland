/** Why a script document cannot be lowered. */
export type LowerRefusal =
  /** A field of a typed line or a computer seat is null: the author has not filled it. */
  | 'emptyField'
  /** An id names nothing of the document, or a thing of the wrong kind. */
  | 'danglingReference'
  /** Two things of one scope share an id. */
  | 'repeatedId'
  /** A content name the running content has no record for. */
  | 'unknownName'
  /** A building whose set, type, variant and stage name no look of the running content. */
  | 'unknownBuilding'
  /** A field names the seat its rule runs for, in a rule that runs for none. */
  | 'noSeat'
  /** The tributes, one for every seat of each a seat has one of, are more than the game's slots. */
  | 'noFreeSlot';

/** A script document the game cannot build a world from; `where` is the path of the value. */
export class ScriptNotLowered extends Error {
  constructor(
    readonly reason: LowerRefusal,
    readonly where: string,
  ) {
    super(`script: ${reason} at ${where}`);
  }
}

/** `value`, a filled field; throws for one the author left empty. */
export function filled<Value>(value: Value | null, where: string): Value {
  if (value === null) throw new ScriptNotLowered('emptyField', where);
  return value;
}

/** The entries of `list` by id; throws when two share one. */
export function byId<Entry extends { readonly id: string }>(
  list: readonly Entry[],
  where: string,
): Map<string, Entry> {
  const entries = new Map<string, Entry>();
  for (const entry of list) {
    if (entries.has(entry.id)) throw new ScriptNotLowered('repeatedId', `${where} ${entry.id}`);
    entries.set(entry.id, entry);
  }
  return entries;
}

/** What `id` names in `entries`; throws when it names nothing. */
export function named<Entry>(
  entries: Pick<ReadonlyMap<string, Entry>, 'get'>,
  id: string,
  where: string,
): Entry {
  const entry = entries.get(id);
  if (entry === undefined) throw new ScriptNotLowered('danglingReference', `${where} (${id})`);
  return entry;
}
