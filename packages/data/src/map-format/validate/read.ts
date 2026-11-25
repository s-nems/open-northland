import { utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { ASSET_MAX_BYTES } from '../assets.js';
import {
  type DocumentTexts,
  MAX_MAP_DOCUMENT_BYTES,
  type MapFiles,
  type SubMapDocumentKind,
} from '../files.js';
import { Header, headerMismatch, MAP_DOCUMENTS, type MapDocumentKind } from '../header.js';
import { SubMapId } from '../ids.js';
import { FrozenMeta, MAX_SUB_MAPS } from '../meta.js';
import { MAP_FORMAT_VERSION } from '../version.js';
import {
  type FindingDocument,
  Findings,
  type MapRefusal,
  type RefusalParams,
  type RefusalReason,
  refusal,
} from './findings.js';

const SUB_MAP_DOCUMENTS = MAP_DOCUMENTS.filter((kind): kind is SubMapDocumentKind => kind !== 'meta');

/** The sub-maps a meta document lists, read before the document's shape is checked. */
const ListedSubMaps = z.object({ subMaps: z.array(z.object({ id: SubMapId })) });

/** A document as JSON, with the header that places it. */
interface ReadDocument {
  readonly value: unknown;
  readonly header: Header;
}

/** The documents of the main map or of one sub-map as JSON. */
export type ReadScope<Kind extends MapDocumentKind = SubMapDocumentKind> = Readonly<
  Record<Kind, ReadDocument>
>;

/** A map's documents as JSON, each in the place its header names. */
export interface ReadMap {
  readonly main: ReadScope<MapDocumentKind>;
  /** In the order the meta document lists them. */
  readonly subMaps: ReadonlyMap<SubMapId, ReadScope>;
}

/** Stage 1: every asset file within the cap of its type, and the documents together within theirs. */
export function sizeRefusals(files: MapFiles): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  for (const [asset, file] of files.assets ?? []) {
    const max = ASSET_MAX_BYTES[file.type];
    if (file.bytes.length > max) {
      refusals.push(refusal('size.assetTooLarge', WHOLE_MAP, [], { asset, bytes: file.bytes.length, max }));
    }
  }
  const texts = [files.documents, ...suppliedSubMaps(files).values()].flatMap((documents) =>
    Object.values(documents).filter((text) => text !== undefined),
  );
  const bytes = documentBytes(texts);
  if (bytes > MAX_MAP_DOCUMENT_BYTES) {
    refusals.push(refusal('size.documentsTooLarge', WHOLE_MAP, [], { bytes, max: MAX_MAP_DOCUMENT_BYTES }));
  }
  return refusals;
}

/**
 * Stage 2: every document present and valid JSON, its header naming the document, the map and the
 * sub-map it was read as, and sub-map files exactly for the sub-maps the meta document lists. A
 * listing or a copy with more sub-maps than a map may join is refused before any of them is read. A
 * room copy holds no sub-map, so its listing is not compared; neither is a listing in a newer format,
 * which the version stage refuses, nor one that does not parse, which the shape stage names.
 */
export function readDocuments(files: MapFiles): ReadMap | Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  const read = (
    text: string | undefined,
    document: MapDocumentKind,
    subMap: string | null,
    map: string | null,
  ): ReadDocument | null => {
    const at = { document, subMap };
    if (text === undefined) return refuse(refusals, 'parse.missingDocument', at, {});
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      return refuse(refusals, 'parse.invalidJson', at, { detail });
    }
    const header = Header.safeParse(isRecord(value) ? value.header : undefined);
    if (!header.success) {
      const detail = z.prettifyError(header.error);
      return refuse(refusals, 'parse.unreadableHeader', at, { detail });
    }
    const mismatch = headerMismatch(header.data, { document, subMap, map: map ?? header.data.map });
    if (mismatch !== null) {
      return refuse(refusals, MISMATCH_REASONS[mismatch.field], at, {
        expected: mismatch.expected ?? '',
        found: mismatch.found ?? '',
      });
    }
    return { value, header: header.data };
  };

  const meta = read(files.documents.meta, 'meta', null, null);
  const map = meta?.header.map ?? null;
  const scope = <Kind extends MapDocumentKind>(
    kinds: readonly Kind[],
    texts: DocumentTexts<Kind>,
    subMap: string | null,
  ): Record<Kind, ReadDocument> | null => {
    const documents: Partial<Record<Kind, ReadDocument>> = {};
    let complete = true;
    for (const kind of kinds) {
      const document = kind === 'meta' ? meta : read(texts[kind], kind, subMap, map);
      if (document === null) complete = false;
      else documents[kind] = document;
    }
    // Every kind was read, so the record is whole.
    return complete ? (documents as Record<Kind, ReadDocument>) : null;
  };

  const main = scope(MAP_DOCUMENTS, files.documents, null);
  const supplied = suppliedSubMaps(files);
  const listing = files.copy === 'room' || meta === null ? null : listedSubMaps(meta);
  const tooMany = [listing?.length ?? 0, supplied.size].find((length) => length > MAX_SUB_MAPS);
  if (tooMany !== undefined) {
    const once = new Findings<MapRefusal>();
    const at = { document: 'meta', subMap: null } as const;
    once.push(refusal('parse.tooManySubMaps', at, ['subMaps'], { length: tooMany, max: MAX_SUB_MAPS }));
    return once;
  }
  const listed = listing?.ids ?? null;
  const subMaps = new Map<SubMapId, ReadScope>();
  for (const id of listed ?? supplied.keys()) {
    const documents = scope(SUB_MAP_DOCUMENTS, supplied.get(id) ?? {}, id);
    const parsed = SubMapId.safeParse(id);
    if (documents !== null && parsed.success) subMaps.set(parsed.data, documents);
  }
  if (listed !== null) {
    for (const subMap of supplied.keys()) {
      if (!listed.has(subMap)) refuse(refusals, 'parse.unlistedSubMap', { document: null, subMap }, {});
    }
  }
  return !refusals.empty || main === null ? refusals : { main, subMaps };
}

/** Stage 3: no document written in a newer format than this game reads. */
export function versionRefusals(read: ReadMap): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  let format = 0;
  for (const scope of [read.main, ...read.subMaps.values()]) {
    for (const document of Object.values(scope)) format = Math.max(format, document.header.format);
  }
  if (format <= MAP_FORMAT_VERSION) return refusals;
  const frozen = FrozenMeta.safeParse(read.main.meta.value);
  const release = frozen.success ? (frozen.data.identity.saved?.release ?? '') : '';
  refusals.push(
    refusal('version.newer', { document: 'meta', subMap: null }, ['header', 'format'], { format, release }),
  );
  return refusals;
}

const WHOLE_MAP: FindingDocument = { document: null, subMap: null };
const NO_SUB_MAPS: ReadonlyMap<string, DocumentTexts<SubMapDocumentKind>> = new Map();

const MISMATCH_REASONS = {
  document: 'parse.wrongDocument',
  map: 'parse.wrongMap',
  subMap: 'parse.wrongSubMap',
} as const satisfies Record<string, RefusalReason>;

/** Records a refusal about a whole document and gives the caller its "no document" answer. */
function refuse<Reason extends RefusalReason>(
  refusals: Findings<MapRefusal>,
  reason: Reason,
  at: FindingDocument,
  params: RefusalParams[Reason],
): null {
  refusals.push(refusal(reason, at, [], params));
  return null;
}

/** The files of the sub-maps a copy holds; a room copy holds none. */
function suppliedSubMaps(files: MapFiles): ReadonlyMap<string, DocumentTexts<SubMapDocumentKind>> {
  return files.copy === 'whole' ? files.subMaps : NO_SUB_MAPS;
}

/**
 * What a meta document of this format lists as its sub-maps: how many, and their ids when the
 * listing is short enough to read and parses. Null for a meta document of a newer format, and null
 * ids for a listing that does not parse.
 */
function listedSubMaps(
  meta: ReadDocument,
): { readonly length: number; readonly ids: ReadonlySet<string> | null } | null {
  if (meta.header.format > MAP_FORMAT_VERSION) return null;
  const raw = isRecord(meta.value) ? meta.value.subMaps : undefined;
  const length = Array.isArray(raw) ? raw.length : 0;
  if (length > MAX_SUB_MAPS) return { length, ids: null };
  const listed = ListedSubMaps.safeParse(meta.value);
  return { length, ids: listed.success ? new Set(listed.data.subMaps.map((subMap) => subMap.id)) : null };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The most bytes UTF-8 takes per UTF-16 code unit. */
const MAX_BYTES_PER_UNIT = 3;

/** The UTF-8 size of `texts` together; for texts too short to pass the cap in any encoding, their
 *  length in code units, which is never more than that size. */
function documentBytes(texts: readonly string[]): number {
  const units = texts.reduce((total, text) => total + text.length, 0);
  if (units * MAX_BYTES_PER_UNIT <= MAX_MAP_DOCUMENT_BYTES) return units;
  return texts.reduce((total, text) => total + utf8ToBytes(text).length, 0);
}
