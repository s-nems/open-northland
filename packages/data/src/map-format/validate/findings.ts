import type { MapDocumentKind } from '../header.js';

/** The loader's checks in the order it runs them; a stage that refuses stops the later ones. */
export type ValidationStage =
  | 'size'
  | 'parse'
  | 'version'
  | 'shape'
  | 'identity'
  | 'references'
  | 'contentNames'
  | 'fit'
  | 'assets'
  | 'playable';

/** A kind of content a map names. */
export type ContentNameKind =
  | 'tribe'
  | 'species'
  | 'job'
  | 'good'
  | 'vehicle'
  | 'houseType'
  | 'house'
  | 'landscape'
  | 'experienceTrack'
  | 'palette';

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
type Detail = {
  /** The parser's or schema's own words, for whoever wrote the file by hand. */
  readonly detail: string;
};
type Mismatch = {
  readonly expected: string;
  readonly found: string;
};

/**
 * Why the game refuses a map, `<stage>.<camelCase>`, with what each reason tells its reader. Ids are
 * stable: the game and the editor translate them. A sub-map id reads as the empty string for the
 * main map.
 */
export interface RefusalParams {
  'size.assetTooLarge': OfAsset & { readonly bytes: number; readonly max: number };
  'size.documentsTooLarge': { readonly bytes: number; readonly max: number };
  'parse.missingDocument': None;
  'parse.invalidJson': Detail;
  'parse.unreadableHeader': Detail;
  'parse.wrongDocument': Mismatch;
  'parse.wrongMap': Mismatch;
  'parse.wrongSubMap': Mismatch;
  /** Files of a sub-map the meta document does not list. */
  'parse.unlistedSubMap': None;
  /** `release` is the game release that saved the map, empty when the meta document does not say. */
  'version.newer': { readonly format: number; readonly release: string };
  'shape.invalid': Detail;
  'shape.lane': Detail;
  'identity.repeatedId': OfId;
  'identity.repeatedSeat': OfSeat;
  'identity.repeatedValue': { readonly value: string };
  'identity.repeatedSlot': { readonly slot: number };
  /** Buildings and animals share one number space. */
  'identity.repeatedGroupNumber': { readonly number: number };
  'identity.repeatedRelation': { readonly from: number; readonly to: number };
  'identity.repeatedLock': { readonly kind: string; readonly a: number; readonly b: number };
  'identity.repeatedPageLabel': { readonly label: string };
  'identity.repeatedAsset': OfAsset;
  'identity.repeatedGood': { readonly good: string };
  /** A field of a typed line or a computer seat the author has not filled. */
  'references.emptyField': None;
  'references.dangling': OfId;
  'references.wrongKind': OfId & Mismatch;
  /** `pack` is the data pack the map's names were checked against when it was saved. */
  'contentNames.missing': { readonly kind: ContentNameKind; readonly name: string; readonly pack: string };
  'contentNames.missingHouseLevel': { readonly name: string; readonly level: number; readonly pack: string };
  'fit.offMap': { readonly hx: number; readonly hy: number };
  'fit.unlistedModuleSeat': OfSeat;
  'assets.missing': OfAsset;
  'assets.wrongLength': OfAsset & { readonly expected: number; readonly found: number };
  /** `found` is the id the file's bytes give. */
  'assets.wrongHash': OfAsset & { readonly found: string };
  'assets.wrongType': OfAsset & Mismatch;
  'playable.noPersonSeat': None;
  'playable.personSeatWithoutUnit': OfSeat;
}
export type RefusalReason = Prefixed<keyof RefusalParams, ValidationStage>;

/** What a map loads with and its author may want to look at, `<document>.<camelCase>`. */
export interface WarningParams {
  /** A line kept as written; `op` is its first token. */
  'script.rawLine': { readonly op: string };
  /** A seat the script's roster does not list. */
  'script.unlistedSeat': OfSeat;
  /** Script player 20 in a player field where the game reads no seat. */
  'script.wildSeatUnread': None;
  'script.placeOffMap': OfId;
  /** A repeating rule without a time condition. */
  'script.repeatWithoutTime': OfId;
  /** A slot that reads a `buildings` group as animals. */
  'script.animalsReadBuildings': OfId;
  'strings.missingMainLanguage': OfId & { readonly language: string };
  'meta.missingMainLanguage': { readonly language: string };
  'meta.unreferencedAsset': OfAsset;
  'meta.staleIntendedMark': { readonly check: string; readonly subject: string };
  'meta.danglingEndingFolder': OfId;
  'terrain.unknownMaterial': { readonly name: string };
  'terrain.unknownPattern': { readonly name: string };
  'terrain.unknownTransition': { readonly name: string };
  'terrain.unknownObjectType': { readonly name: string };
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
export type FindingParams = Readonly<Record<string, string | number>>;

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

export interface MapRefusal extends FindingPlace {
  readonly reason: RefusalReason;
  readonly params: FindingParams;
}

export interface MapWarning extends FindingPlace {
  readonly warning: WarningId;
  readonly params: FindingParams;
}

export function refusal<Reason extends RefusalReason>(
  reason: Reason,
  at: FindingDocument,
  path: FindingPath,
  params: RefusalParams[Reason],
): MapRefusal {
  return { reason, params, document: at.document, subMap: at.subMap, path };
}

export function warning<Id extends WarningId>(
  id: Id,
  at: FindingDocument,
  path: FindingPath,
  params: WarningParams[Id],
): MapWarning {
  return { warning: id, params, document: at.document, subMap: at.subMap, path };
}
