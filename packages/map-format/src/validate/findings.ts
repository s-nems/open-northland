import type { MapDocumentKind } from '../header.js';

/** The loader's checks in the order it runs them; a stage that refuses stops the later ones. */
export const VALIDATION_STAGES = [
  'size',
  'version',
  'parse',
  'shape',
  'identity',
  'references',
  'contentNames',
  'fit',
  'assets',
  'playable',
] as const;
export type ValidationStage = (typeof VALIDATION_STAGES)[number];

/** The kinds of content a map names. A `profession` is a trade: the format's own professions
 *  (`civilian`, `soldier`, `hero`) are no content names. */
export const CONTENT_NAME_KINDS = [
  'tribe',
  'species',
  'monster',
  'profession',
  'hero',
  'good',
  'vehicle',
  'houseType',
  'buildingSet',
  'landscape',
  'pattern',
  'experienceTrack',
  'palette',
] as const;
export type ContentNameKind = (typeof CONTENT_NAME_KINDS)[number];

type None = Record<string, never>;
type OfAsset = {
  readonly asset: string;
};
type OfId = {
  readonly id: string;
};
type OfSeat = {
  readonly seat: number;
};
/** A person by what the map names him as; a civilian's stage and sex only where he has one. */
type OfPerson = {
  readonly profession: string;
  readonly stage?: string;
  readonly sex?: string;
};
type Detail = {
  /** The parser's or schema's own words, for whoever wrote the file by hand. */
  readonly detail: string;
};
type Mismatch = {
  readonly expected: string;
  readonly found: string;
};
/** A building by its house type and set, checked against data pack `pack` when the map was saved. */
type OfBuilding = {
  readonly houseType: string;
  readonly set: string;
  readonly pack?: string;
};
/** A building's look; `variant` is absent for the one look of its type that has none. */
type OfLook = OfBuilding & { readonly variant?: string };

/**
 * Why the game refuses a map, `<stage>.<camelCase>`, with what each reason tells its reader. Ids are
 * stable: the game and the editor translate them. A sub-map id reads as the empty string for the
 * main map.
 */
export interface RefusalParams {
  'size.assetTooLarge': OfAsset & { readonly bytes: number; readonly max: number };
  'size.documentsTooLarge': { readonly bytes: number; readonly max: number };
  /** The editor's own document, which the game reads no further. */
  /** `release` is the game release that saved the map, empty when the meta document does not say. */
  'version.newer': { readonly format: number; readonly release: string };
  /** The documents are written in different formats, from `oldest` to `newest`. */
  'version.mixed': { readonly oldest: number; readonly newest: number };
  /** The documents are in the older format `format`, which no step lifts or whose step failed. */
  'version.unliftable': { readonly format: number };
  'parse.missingDocument': None;
  'parse.invalidJson': Detail;
  'parse.unreadableHeader': Detail;
  'parse.wrongDocument': Mismatch;
  'parse.wrongMap': Mismatch;
  'parse.wrongSubMap': Mismatch;
  /** Files of a sub-map the meta document does not list. */
  'parse.unlistedSubMap': None;
  /** More sub-maps listed, or more sub-maps' files held, than a map may join. */
  'parse.tooManySubMaps': { readonly length: number; readonly max: number };
  'shape.invalid': Detail;
  'shape.lane': Detail;
  /** A list or record with more entries than the format lets it hold; none of them was read. */
  'shape.listTooLong': { readonly length: number; readonly max: number };
  /** A list or record so wrong that only its first `checked` entries were checked. */
  'shape.uncheckedRest': { readonly checked: number; readonly length: number };
  /** A converted original holds what only a map made in the editor holds. */
  'shape.editorOnly': None;
  'identity.repeatedId': OfId;
  'identity.repeatedSeat': OfSeat;
  'identity.repeatedValue': { readonly value: string };
  'identity.repeatedSlot': { readonly slot: number };
  'identity.repeatedRelation': { readonly from: number; readonly to: number };
  'identity.repeatedRelationFlag': { readonly kind: string; readonly a: number; readonly b: number };
  'identity.repeatedPageLabel': { readonly label: string };
  'identity.repeatedAsset': OfAsset;
  'identity.repeatedGood': { readonly good: string };
  /** A sub-map's script lists counters the map shares, which only the main script declares. */
  'identity.sharedOffMain': None;
  'identity.optionOffMain': None;
  'identity.tooManyOptions': { readonly max: number };
  /** A field of a typed line or a computer seat the author has not filled. */
  'references.emptyField': None;
  'references.dangling': OfId;
  'references.wrongKind': OfId & Mismatch;
  /** A field that takes a place that stays where it is names place `id`, which follows a group or is
   *  moved by a rule: a computer seat's plan, or for one that follows a group, a line that moves it. */
  'references.placeMoves': OfId;
  /** A field names the seat its rule runs for, in a rule that runs once. */
  'references.thisSeatOutside': None;
  /** Counter, group, place or tribute `id`, which each seat has one of, is named where no player is
   *  given: by a rule that runs once, a unit of no seat, a place that is one place, or a page. */
  'references.perSeatOutside': OfId;
  /** Rule `id`, which runs for each seat, is read as one rule by a condition or a computer plan
   *  whose every seat it does not run for. */
  'references.seatRuleAmbiguous': OfId;
  /** A sub-map's script starts its own sub-map. */
  'references.subMapStartsItself': None;
  /** A sub-map's script starts sub-map `id`, whose starts lead back to it. */
  'references.subMapCycle': OfId;
  /** A person, a vehicle or a ban that names no people stands on a seat the roster does not list, or
   *  on one that is no player's and reads as its named form, so it is of no people. */
  'references.noSeatTribe': { readonly seat: number | string };
  /** A person, a vehicle or a ban names the people of its own seat, which it is of without naming it. */
  'references.ownTribeNamed': OfSeat & { readonly tribe: string };
  /** `pack` is the data pack the map's names were checked against when it was saved, absent for a
   *  converted original, which was never checked. */
  'contentNames.missing': { readonly kind: ContentNameKind; readonly name: string; readonly pack?: string };
  /** A building's set has no look of its house type. */
  'contentNames.buildingNotInSet': OfBuilding;
  /** A building names no variant, and every look of its type in its set has one. */
  'contentNames.buildingVariantRequired': OfBuilding;
  /** A building names a variant its type has no look of in its set. */
  'contentNames.unknownBuildingVariant': OfBuilding & { readonly variant: string };
  /** A building stands at a stage past the `stages` its look has. */
  'contentNames.buildingStageOutOfRange': OfLook & { readonly stage: number; readonly stages: number };
  /** A building of a look with one stage stands at a later one. */
  'contentNames.buildingNotStaged': OfLook & { readonly stage: number };
  /** A people has no person of the identity: not the profession, or no soldier who fights with the
   *  weapon. `tribe` is absent where the person is of whatever people. */
  'contentNames.unofferedFigure': OfPerson & {
    readonly tribe?: string;
    readonly weapon?: string;
    readonly hero?: string;
  };
  /** A person names a monster's or an animal's tribe, which no person is of. */
  'contentNames.notAPeople': { readonly tribe: string };
  /** A person that names no people stands on a seat of a monster's or an animal's tribe. */
  'contentNames.noOwnPeople': OfSeat & { readonly tribe: string };
  /** A placed person holds a good in a slot it does not fill, or one the job he is played as may not
   *  hold; `job` is absent for a man of no people, who holds none. */
  'contentNames.unfitEquipment': { readonly job?: string; readonly good: string };
  /** A placed person who keeps his stage's body, a baby's or a child's, by the job he is played as,
   *  has hit points or a size of his own. */
  'contentNames.unfitBody': { readonly job: string };
  /** A custom item names a base that is unknown, not equippable or of another slot. */
  'contentNames.itemBase': {
    readonly item: string;
    readonly base: string;
    readonly slot: string;
  };
  /** A line gives people a good no slot takes. */
  'contentNames.notEquipment': { readonly good: string };
  /** A line replaces people's weapon with, or by, a good that is no weapon. */
  'contentNames.notWeapon': { readonly good: string };
  /** The terrain names contents for an object of graphic `name`, which is no chest. */
  'contentNames.notChest': { readonly name: string };
  'fit.offMap': { readonly hx: number; readonly hy: number };
  /** A language of an editor page's text holds more paragraphs than the book sets. */
  'fit.pageTextTooLong': { readonly paragraphs: number; readonly max: number };
  /** A lobby table on a script that does not play as multiplayer: a sub-map's, or the main script of a
   *  map its meta document does not list for multiplayer. */
  'fit.lobbyOffMultiplayer': None;
  /** A line that permits, discovers or asks of a profession names a weapon (`UNARMED_FIGURE_LINES`). */
  'fit.armedProfessionLine': None;
  /** The tributes, one for every seat of each a seat has one of, are more than the game's `max`
   *  slots. */
  'fit.tooManyTributes': { readonly max: number };
  'assets.missing': OfAsset;
  'assets.wrongLength': OfAsset & { readonly expected: number; readonly found: number };
  /** `found` is the id the file's bytes give. */
  'assets.wrongHash': OfAsset & { readonly found: string };
  'assets.wrongType': OfAsset & Mismatch;
  /** A picture whose container gives other sides than `width` x `height` or a side past the
   *  format's cap; 0 x 0 for one that cannot be read, such as an animated or cut WebP. */
  'assets.wrongSize': OfAsset & {
    readonly width: number;
    readonly height: number;
    readonly foundWidth: number;
    readonly foundHeight: number;
  };
  'playable.noPersonSeat': None;
  'playable.personSeatWithoutUnit': OfSeat;
}
export type RefusalReason = Prefixed<keyof RefusalParams, ValidationStage>;

/** Every reason, so one read back from where a list keeps it can be told from any other text. */
const REFUSAL_REASONS: { readonly [Reason in RefusalReason]: true } = {
  'size.assetTooLarge': true,
  'size.documentsTooLarge': true,
  'version.newer': true,
  'version.mixed': true,
  'version.unliftable': true,
  'parse.missingDocument': true,
  'parse.invalidJson': true,
  'parse.unreadableHeader': true,
  'parse.wrongDocument': true,
  'parse.wrongMap': true,
  'parse.wrongSubMap': true,
  'parse.unlistedSubMap': true,
  'parse.tooManySubMaps': true,
  'shape.invalid': true,
  'shape.lane': true,
  'shape.listTooLong': true,
  'shape.uncheckedRest': true,
  'shape.editorOnly': true,
  'identity.repeatedId': true,
  'identity.repeatedSeat': true,
  'identity.repeatedValue': true,
  'identity.repeatedSlot': true,
  'identity.repeatedRelation': true,
  'identity.repeatedRelationFlag': true,
  'identity.repeatedPageLabel': true,
  'identity.repeatedAsset': true,
  'identity.repeatedGood': true,
  'identity.sharedOffMain': true,
  'identity.optionOffMain': true,
  'identity.tooManyOptions': true,
  'references.emptyField': true,
  'references.dangling': true,
  'references.wrongKind': true,
  'references.placeMoves': true,
  'references.thisSeatOutside': true,
  'references.perSeatOutside': true,
  'references.seatRuleAmbiguous': true,
  'references.subMapStartsItself': true,
  'references.subMapCycle': true,
  'references.noSeatTribe': true,
  'references.ownTribeNamed': true,
  'contentNames.missing': true,
  'contentNames.buildingNotInSet': true,
  'contentNames.buildingVariantRequired': true,
  'contentNames.unknownBuildingVariant': true,
  'contentNames.buildingStageOutOfRange': true,
  'contentNames.buildingNotStaged': true,
  'contentNames.unofferedFigure': true,
  'contentNames.notAPeople': true,
  'contentNames.noOwnPeople': true,
  'contentNames.unfitEquipment': true,
  'contentNames.unfitBody': true,
  'contentNames.itemBase': true,
  'contentNames.notEquipment': true,
  'contentNames.notWeapon': true,
  'contentNames.notChest': true,
  'fit.offMap': true,
  'fit.pageTextTooLong': true,
  'fit.lobbyOffMultiplayer': true,
  'fit.armedProfessionLine': true,
  'fit.tooManyTributes': true,
  'assets.missing': true,
  'assets.wrongLength': true,
  'assets.wrongHash': true,
  'assets.wrongType': true,
  'assets.wrongSize': true,
  'playable.noPersonSeat': true,
  'playable.personSeatWithoutUnit': true,
};

/** Every reason the game refuses a map for. */
export const REFUSAL_REASON_IDS = Object.keys(REFUSAL_REASONS) as readonly RefusalReason[];

export function isRefusalReason(value: unknown): value is RefusalReason {
  return typeof value === 'string' && Object.hasOwn(REFUSAL_REASONS, value);
}

/** What a map loads with and its author may want to look at, `<document>.<camelCase>`. */
export interface WarningParams {
  /** A seat the script's roster does not list. */
  'script.unlistedSeat': OfSeat;
  'script.placeOffMap': OfId;
  /** A repeating rule without a time condition. */
  'script.repeatWithoutTime': OfId;
  /** A rule for several seats that names neither its own seat nor a thing each seat has one of, so
   *  every run does the same. */
  'script.seatRunsAlike': OfId;
  /** A `switchOnRandomRules` line asking for more rules than it lists, which switches every one on. */
  'script.randomCountPastRules': { readonly count: number; readonly rules: number };
  /** Goal table rows on a script that is not the main one of a map listed for multiplayer, which the
   *  game does not read. */
  'script.victoryOffMultiplayer': None;
  'texts.missingMainLanguage': OfId & { readonly language: string };
  'meta.missingMainLanguage': { readonly language: string };
  'meta.unreferencedAsset': OfAsset;
  'terrain.unknownMaterial': { readonly name: string };
  'terrain.unknownPattern': { readonly name: string };
  'terrain.unknownTransition': { readonly name: string };
  'terrain.unknownObjectType': { readonly name: string };
  /** A closed chest of graphic `name` whose contents the terrain does not name: it opens to what its
   *  level's number names, nothing for a number the chest table lacks. */
  'terrain.chestWithoutContents': { readonly name: string };
  /** A `placeObject` line laying a closed chest of graphic `name`, which names no contents: the chest
   *  opens to what its size's number names, nothing for a number the chest table lacks. */
  'script.chestWithoutContents': { readonly name: string };
}
export type WarningId = Prefixed<keyof WarningParams, MapDocumentKind>;

/** `Ids` when each starts with one of `Prefix`, else nothing, so no finding can be made: a reason is
 *  named after its stage and a warning after its document. */
type Prefixed<Ids extends string, Prefix extends string> = [
  Ids extends `${Prefix}.${string}` ? never : Ids,
] extends [never]
  ? Ids
  : never;

export type FindingPath = readonly (string | number)[];

/** The document a finding lies in: null for a file that is no document or for the map as a whole,
 *  and a null sub-map for the main map. */
export interface FindingDocument {
  readonly document: MapDocumentKind | null;
  readonly subMap: string | null;
}

/** Where a finding lies: its document and the path to the value within it. */
export interface FindingPlace extends FindingDocument {
  readonly path: FindingPath;
}

/** One reason the game refuses a map, with the parameters of that reason. */
export type MapRefusal = {
  readonly [Reason in RefusalReason]: FindingPlace & {
    readonly reason: Reason;
    readonly params: RefusalParams[Reason];
  };
}[RefusalReason];

/** One thing a map loads with and its author may want to look at, with the parameters of its id. */
export type MapWarning = {
  readonly [Id in WarningId]: FindingPlace & { readonly warning: Id; readonly params: WarningParams[Id] };
}[WarningId];

export function refusal<Reason extends RefusalReason>(
  reason: Reason,
  at: FindingDocument,
  path: FindingPath,
  params: RefusalParams[Reason],
): MapRefusal {
  // A reason with the parameters of that same reason is one member of the union.
  return { reason, params: cut(params), document: at.document, subMap: at.subMap, path } as MapRefusal;
}

export function warning<Id extends WarningId>(
  id: Id,
  at: FindingDocument,
  path: FindingPath,
  params: WarningParams[Id],
): MapWarning {
  // An id with the parameters of that same id is one member of the union.
  return { warning: id, params: cut(params), document: at.document, subMap: at.subMap, path } as MapWarning;
}

/** The most refusals of one stage, and the most warnings, a result lists; the rest are counted. */
export const MAX_LISTED_FINDINGS = 1000;
/** The most characters of one parameter a finding carries, whatever the document held there. */
const MAX_PARAM_CHARS = 300;

/** The findings of one stage, or a map's warnings: the first of them kept, the rest only counted, so
 *  a result's size does not grow with its input. */
export class Findings<Finding> {
  readonly listed: Finding[] = [];
  /** How many findings were raised past the listed ones. */
  omitted = 0;

  push(finding: Finding): void {
    if (this.full) this.omitted++;
    else this.listed.push(finding);
  }

  /** Whether the list holds all it lists, so that further checking only counts. */
  get full(): boolean {
    return this.listed.length >= MAX_LISTED_FINDINGS;
  }

  get empty(): boolean {
    return this.listed.length === 0;
  }
}

/** `params` with every text cut to a length a result can carry. */
function cut<Params extends Readonly<Record<string, string | number>>>(params: Params): Params {
  const entries = Object.entries(params).map(([name, value]) => [
    name,
    typeof value === 'string' && value.length > MAX_PARAM_CHARS
      ? `${value.slice(0, MAX_PARAM_CHARS)}...`
      : value,
  ]);
  // Cutting a text keeps every parameter's name and type.
  return Object.fromEntries(entries) as Params;
}
