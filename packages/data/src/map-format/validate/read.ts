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
import { FrozenMeta } from '../meta.js';
import { MAP_FORMAT_VERSION } from '../version.js';
import {
  type FindingDocument,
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
export function sizeRefusals(files: MapFiles): MapRefusal[] {
  const refusals: MapRefusal[] = [];
  for (const [asset, file] of files.assets ?? []) {
    const max = ASSET_MAX_BYTES[file.type];
    if (file.bytes.length > max) {
      refusals.push(refusal('size.assetTooLarge', WHOLE_MAP, [], { asset, bytes: file.bytes.length, max }));
    }
  }
  const texts = [files.documents, ...files.subMaps.values()].flatMap((documents) =>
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
 * sub-map it was read as, and sub-map files exactly for the sub-maps the meta document lists. The
 * listing of a map in a newer format is not read: the version stage refuses that map.
 */
export function readDocuments(files: MapFiles): ReadMap | MapRefusal[] {
  const refusals: MapRefusal[] = [];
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
      return refuse(refusals, 'parse.invalidJson', at, { detail: err instanceof Error ? err.message : '' });
    }
    const header = Header.safeParse(isRecord(value) ? value.header : undefined);
    if (!header.success) {
      return refuse(refusals, 'parse.unreadableHeader', at, { detail: z.prettifyError(header.error) });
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
  const listed = meta === null || meta.header.format > MAP_FORMAT_VERSION ? null : listedSubMaps(meta.value);
  const subMaps = new Map<SubMapId, ReadScope>();
  for (const id of listed ?? files.subMaps.keys()) {
    const documents = scope(SUB_MAP_DOCUMENTS, files.subMaps.get(id) ?? {}, id);
    const parsed = SubMapId.safeParse(id);
    if (documents !== null && parsed.success) subMaps.set(parsed.data, documents);
  }
  if (listed !== null) {
    for (const subMap of files.subMaps.keys()) {
      if (!listed.includes(subMap)) refuse(refusals, 'parse.unlistedSubMap', { document: null, subMap }, {});
    }
  }
  return refusals.length > 0 || main === null ? refusals : { main, subMaps };
}

/** Stage 3: no document written in a newer format than this game reads. */
export function versionRefusals(read: ReadMap): MapRefusal[] {
  const documents = [read.main, ...read.subMaps.values()].flatMap((scope) => Object.values(scope));
  const format = Math.max(...documents.map((document) => document.header.format));
  if (format <= MAP_FORMAT_VERSION) return [];
  const frozen = FrozenMeta.safeParse(read.main.meta.value);
  const release = frozen.success ? frozen.data.identity.saved.release : '';
  return [
    refusal('version.newer', { document: 'meta', subMap: null }, ['header', 'format'], { format, release }),
  ];
}

const WHOLE_MAP: FindingDocument = { document: null, subMap: null };

const MISMATCH_REASONS = {
  document: 'parse.wrongDocument',
  map: 'parse.wrongMap',
  subMap: 'parse.wrongSubMap',
} as const satisfies Record<string, RefusalReason>;

/** Records a refusal about a whole document and gives the caller its "no document" answer. */
function refuse<Reason extends RefusalReason>(
  refusals: MapRefusal[],
  reason: Reason,
  at: FindingDocument,
  params: RefusalParams[Reason],
): null {
  refusals.push(refusal(reason, at, [], params));
  return null;
}

function listedSubMaps(meta: unknown): string[] {
  const listed = ListedSubMaps.safeParse(meta);
  return listed.success ? [...new Set(listed.data.subMaps.map((subMap) => subMap.id))] : [];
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
