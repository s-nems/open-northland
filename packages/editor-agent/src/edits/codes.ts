import type { UnfoldRefusalCode } from '../script/index.js';

/** Every code a refusal of `apply_edits` carries, with what it means. */
export const EDIT_CODES = {
  busy: 'The player has a stroke or a dialog open, which an edit would join, or the map view is loading.',
  mapChanged: 'Another map was opened while the call ran.',
  changedDuringCall: 'The map changed while the call ran: an edit, an undo, a redo or a terrain stroke.',
  internal: 'An editor function failed on a batch that passed every check.',
  unknownKey: 'A key the object does not take.',
  missingField: 'A key the object needs is absent.',
  invalidValue: 'A value of the wrong type or outside its range.',
  nullValue: 'null where a value is needed; a field stays unfilled only where it already was.',
  tooLong: 'A label, text, paragraph, note, id or name longer than its limit; nothing is clipped.',
  tooManyOps: 'A call with more ops than one call takes, its recipe ops expanded.',
  emptyLine: 'An empty line inside the words of one paragraph of a converted page, which would read as two.',
  unknownOp: 'An op word apply_edits does not know.',
  unknownType: 'An entity type apply_edits does not write.',
  unsupportedOp: 'An op the entity type does not take.',
  badName: 'An "as" that is not "$" followed by letters, digits or "_".',
  duplicateName: 'Two creates give the same $name.',
  unknownName: 'A $name no create of the batch gives.',
  newInBatch: 'An op that needs a stored entity names one this batch creates.',
  sameTarget: 'Two ops of the batch write the same entity.',
  otherScope: 'An id qualified by another scope than the call names.',
  unknownScope: 'An id qualified by a scope the map does not have.',
  unknownSeat: 'A seat the scope does not list.',
  unknownId: 'An id the scope does not hold once the batch is applied.',
  wrongKind: 'An id of another kind than the field takes.',
  unknownKind: 'A line kind the list does not have.',
  'contentNames.missing': 'A content name the data pack does not have.',
  'contentNames.buildingNotInSet': 'A house type the building set has no look of.',
  'contentNames.buildingVariantRequired':
    'A building without the variant every look of its type in its set has.',
  'contentNames.unknownBuildingVariant': 'A variant the building set has no look of for the house type.',
  'contentNames.buildingStageOutOfRange': "A stage past the look's last.",
  'contentNames.buildingNotStaged': 'A stage above 0 on a look of one stage.',
  'contentNames.unofferedFigure': 'A person his people has no job for, or one no people plays.',
  'contentNames.notAPeople': 'A person of a tribe of monsters or animals.',
  'contentNames.noOwnPeople': 'A person without a tribe on a seat whose tribe is no people.',
  'references.noSeatTribe':
    'A person, vehicle, ban or figure without a tribe on a seat the scope does not list.',
  'references.ownTribeNamed': 'A tribe written beside a seat of that tribe, which the format leaves out.',
  'contentNames.notChest': 'An object a placeChest line lays that is no closed chest.',
  'contentNames.unfitEquipment':
    "A placed person's good in a slot it does not fill, or one his job may not hold.",
  'contentNames.unfitBody': "Hit points or a size of his own on a person whose job keeps a child's body.",
  'contentNames.itemBase': 'A custom item whose base is unknown, not equippable or of another slot.',
  'contentNames.notEquipment': 'A line that gives people a good no equipment slot takes.',
  'contentNames.notWeapon': 'A replacePeopleWeapon line naming a good that is no weapon.',
  'identity.repeatedId': 'An id the batch leaves twice in one list.',
  'identity.repeatedSeat': "A seat the batch leaves twice in one list, such as a lobby's hidden seats.",
  'identity.repeatedValue': "A value the batch leaves twice in one list, such as a plan's switchedOff.",
  'identity.repeatedSlot': 'A condition slot two conditions of a plan hold once the batch is applied.',
  'identity.repeatedRelation': 'A stance between two seats the batch leaves twice.',
  'identity.repeatedRelationFlag': 'A flag between two seats the batch leaves twice.',
  'identity.repeatedPageLabel': 'A label two briefing pages share once the batch is applied.',
  'identity.repeatedAsset': 'A file id two files share once the batch is applied.',
  'identity.repeatedGood': "A good the batch leaves twice in one unit's stock.",
  'identity.optionOffMain': "A menu option on a sub-map's counter, which only the main script gives.",
  'identity.tooManyOptions': 'More menu options than a map gives.',
  'identity.sharedOffMain': 'Shared counters listed in a sub-map, which only the main script declares.',
  'references.placeMoves':
    "A place that moves, in a computer seat's plan, or one that follows a group, in a movePlace action.",
  'references.thisSeatOutside': "'thisSeat' in a rule without seats, which runs once.",
  'references.perSeatOutside':
    'A counter, group, place or tribute each seat has one of (perSeat), named where no seat is given.',
  'references.seatRuleAmbiguous':
    "A rule with seats named by a condition of a rule that runs once or for a seat it does not run for, or by such a seat's plan.",
  'references.subMapStartsItself': 'A start of the sub-map the line stands in.',
  'references.subMapCycle': 'A start of a sub-map whose starts lead back to the one the line stands in.',
  'fit.offMap': 'A unit the batch leaves off the map.',
  'fit.tooManyTributes': 'More tributes, counted once per seat for a perSeat one, than the game has slots.',
  'fit.pageTextTooLong': "A briefing page's text with more paragraphs than the book shows.",
  'fit.lobbyOffMultiplayer': 'A lobby table on a sub-map, or on a map not listed for multiplayer.',
  'fit.armedProfessionLine': 'A weapon on a line that permits, discovers or asks of a profession.',
  stale: 'if_match is not the etag of the stored entity: it changed since it was read.',
  inUse: 'A deleted entity is named by rules, plans, pages or seats that stay.',
  useMove: 'A replace or patch that names another folder than the rule stands in.',
  lastFolder: "The script's only folder cannot be deleted.",
  noFreeId: 'The ids of a kind ran out.',
  noFreeSlot: 'Every slot the game has for a new signal, tribute or plan condition is taken.',
  listFull: 'A list that holds as many entries as the format takes.',
  serverAssigned:
    "A group's number, a signal's or tribute's slot or a plan condition's id, which the server assigns.",
  offMap: 'A node outside the map.',
  terrainUnavailable:
    "The host has not built the scope's ground yet; a unit is not created or moved before it is.",
  cannotStand:
    "A node the editor's placement does not take the unit on; the refusal names why and the nearest node that does.",
  noSpot: 'Fewer nodes within max_distance of the anchor take the unit than asked.',
  notSearched: "A unit's placement left unsearched: earlier placements of the batch found no node.",
  tooManyUnits: 'A batch that stands more units than one call takes.',
  noStart: 'A seat named as an anchor owns no unit in the scope, so it has no start.',
  noHouse: "The seat's people raise no building of that type.",
  labelTaken:
    'A label another place of the same shape, group of the same kind, signal or tribute already has; rules, folders and pages may share one.',
  unknownLanguage: 'A text key that is no language the map is written in.',
  requestIdReused: 'A request_id already applied with another payload.',
  requestUndone: "A request_id whose call was applied, then undone by the player's undo.",
  unknownToken:
    'An apply token the session holds no batch for: never given, spent, or forgotten past the newest checked batches or with a map change.',
  scopeChangedSinceCheck: "The call's scope changed after the dry run that gave the apply token.",
  mapChangedSinceCheck:
    'The map changed elsewhere after the dry run that gave the apply token: another scope, the terrain, an undo or a redo.',
  pacingNeedsAll: 'A paced repeat on a rule whose conditions need not all hold.',
  everyEndsOnTime: 'An interval on a rule whose last condition is a timePassed.',
  invalidSeconds: 'A repeat time that is no timePassed value.',
  conditionsFull: 'No room left for the time that paces the rule.',
  oneInterval: 'A second timePassed in a rule that repeats on an interval.',
  paceOrder: 'An "at" that would change which time paces a repeating rule.',
  noLine: "An index past the end of a rule's list, a page's blocks or a plan's rows.",
  lineMismatch: 'The line, block or plan row at index is not what expect describes.',
  planNotOffered:
    'A plan for a seat the computer does not run; the editor offers none until the player sets the seat to Computer or Map AI.',
  slotTaken:
    'A condition slot another condition of the plan holds: c<n> and the signal sg<n> share slot n, and one condition waits for a signal.',
  unknownCondition:
    'A condition id, a signal or a $name of an earlier add_condition that names no condition of the plan.',
  mainScopeOnly:
    'The ending, the mode or a shared counter, which only the main map has, written in a sub-map.',
  endingNotOffered:
    'An ending the editor does not offer on this kind of map, such as a time limit in a skirmish.',
  endingEdited:
    'An ending replace over rules the author changed since the editor wrote them, without "edited": "keep" or "remove".',
  danglingReference:
    'A reference the batch leaves to something the scope does not hold once it is applied, which the game refuses the map for.',
  endingFolder:
    'An op beside an ending replace on the folder the editor wrote for the ending, or on its rules, which the replace rewrites.',
  notMarkable:
    "A check this op cannot mark: a step rather than a warning, or a warning the game's checks find that does not fire yet.",
  unknownRecipe: 'A recipe name search_catalogue does not list in "recipes".',
  unwritableRecipe: 'A recipe the op does not run; the refusal says why or what to write instead.',
  continuationLine: 'An index inside a multi-line action row; a row is addressed by its first line.',
  chestNeedsContents:
    'A closed chest a placeObject line lays, which names no contents; placeChest lays one with them.',
} as const satisfies Readonly<Record<string, string>> & Readonly<Record<UnfoldRefusalCode, string>>;

export type EditCode = keyof typeof EDIT_CODES;

/** The catalogue concept that explains what would work for each code a misuse of an op's form earns. */
export const CODE_CONCEPTS: Readonly<Partial<Record<EditCode, string>>> = {
  unknownOp: 'ops',
  unknownType: 'ops',
  unsupportedOp: 'ops',
  sameTarget: 'ops',
  newInBatch: 'ops',
  useMove: 'ops',
  requestIdReused: 'ops',
  badName: 'names',
  duplicateName: 'names',
  unknownName: 'names',
  stale: 'ifMatch',
  noLine: 'lineOps',
  lineMismatch: 'lineOps',
  continuationLine: 'lineOps',
  paceOrder: 'lineOps',
  slotTaken: 'planOps',
  unknownCondition: 'planOps',
};

/** The codes a retry of the same call cannot fix. */
export const UNFIXABLE: ReadonlySet<EditCode> = new Set(['internal', 'noFreeId']);
