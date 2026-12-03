import type { UnfoldRefusalCode } from '../script/index.js';

/** Every code a refusal of `apply_edits` carries, with what it means. */
export const EDIT_CODES = {
  busy: 'The player has a stroke or a dialog open; an edit would join it.',
  mapChanged: 'Another map was opened while the call ran.',
  internal: 'An editor function failed on a batch that passed every check.',
  unknownKey: 'A key the object does not take.',
  missingField: 'A key the object needs is absent.',
  invalidValue: 'A value of the wrong type or outside its range.',
  nullValue: 'null where a value is needed; a field stays unfilled only where it already was.',
  tooLong: 'A label or note longer than its limit; nothing is clipped.',
  unknownOp: 'An op word apply_edits does not know.',
  unknownType: 'An entity type apply_edits does not write.',
  unsupportedOp: 'An op the entity type does not take.',
  badName: 'An "as" that is not "$" followed by letters, digits or "_".',
  duplicateName: 'Two creates give the same $name.',
  unknownName: 'A $name no create of the batch gives.',
  newInBatch: 'An op that needs a stored entity names one this batch creates.',
  sameTarget: 'Two ops of the batch write the same entity.',
  otherScope: 'An id qualified by another scope than the call names.',
  unknownId: 'An id the scope does not hold once the batch is applied.',
  wrongKind: 'An id of another kind than the field takes.',
  unknownKind: 'A line kind the list does not have.',
  'contentNames.missing': 'A content name the data pack does not have.',
  'contentNames.missingHouseLevel': "A house level the house's chain does not have.",
  stale: 'if_match is not the etag of the stored entity: it changed since it was read.',
  inUse: 'A deleted rule is named by rules that stay.',
  useMove: 'A replace or patch that names another folder than the rule stands in.',
  lastFolder: "The script's only folder cannot be deleted.",
  noFreeId: 'The ids of a kind ran out.',
  requestIdReused: 'A request_id already applied with another payload.',
  pacingNeedsAll: 'A paced repeat on a rule whose conditions need not all hold.',
  everyEndsOnTime: 'An interval on a rule whose last condition is a timePassed.',
  invalidSeconds: 'A repeat time that is no timePassed value.',
  conditionsFull: 'No room left for the time that paces the rule.',
} as const satisfies Readonly<Record<string, string>> & Readonly<Record<UnfoldRefusalCode, string>>;

export type EditCode = keyof typeof EDIT_CODES;

/** The codes a retry of the same call cannot fix. */
export const UNFIXABLE: ReadonlySet<EditCode> = new Set(['internal', 'noFreeId']);
