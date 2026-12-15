import { utf8ToBytes } from '@noble/hashes/utils.js';
import { MAX_SUB_MAPS, SubMapId } from '@open-northland/data';
import { z } from 'zod';
import { ASSET_MAX_BYTES } from '../assets.js';
import {
  type DocumentTexts,
  MAX_MAP_DOCUMENT_BYTES,
  type MapFiles,
  SUB_MAP_DOCUMENTS,
  type SubMapDocumentKind,
} from '../files.js';
import { Header, headerMismatch, MAP_DOCUMENTS, type MapDocumentKind } from '../header.js';
import { type FormatStep, liftedMap, type StepScope } from '../migrate/steps.js';
import { MAP_FORMAT_VERSION, type VersionEnvelope, versionEnvelope, versionEnvelopeOf } from '../version.js';
import {
  type FindingDocument,
  Findings,
  type MapRefusal,
  type RefusalParams,
  type RefusalReason,
  refusal,
} from './findings.js';

/** The sub-maps a meta document lists, read before the document's shape is checked. */
const ListedSubMaps = z.object({ subMaps: z.array(z.object({ id: SubMapId })) });

/** A supplied document's text as JSON, or the parser's words on a text that is none. */
type ParsedText = { readonly value: unknown } | { readonly invalid: string };
type ParsedScope = Readonly<Record<string, ParsedText>>;

/** A map's supplied documents as JSON, by document name, before any header is checked. */
export interface ParsedMap {
  readonly main: ParsedScope;
  /** By sub-map id; none for a room copy. */
  readonly subMaps: ReadonlyMap<string, ParsedScope>;
}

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

/**
 * Read before every stage: a map whose meta document names a newer format than this game reads is
 * told as one, whatever else its files hold. Only the version envelope is read, and only of a meta
 * document that alone is within the cap of all documents.
 */
export function newerMapRefusals(files: MapFiles): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  const text = files.documents.meta;
  const envelope = text === undefined || text.length > MAX_MAP_DOCUMENT_BYTES ? null : versionEnvelope(text);
  if (envelope !== null && envelope.format > MAP_FORMAT_VERSION) refusals.push(newer(envelope));
  return refusals;
}

/** Stage 1: every asset file within the cap of its type and the documents together within theirs. The
 *  editor's document never refuses a map: a reader drops one too large to read. */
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

/** Every supplied document's text as JSON. A copy with more sub-maps than a map may join has none of
 *  them parsed: the parse stage refuses it by their count. */
export function parsedTexts(files: MapFiles): ParsedMap {
  const scope = (texts: Readonly<Record<string, string | undefined>>): ParsedScope => {
    const parsed: Record<string, ParsedText> = {};
    for (const [name, text] of Object.entries(texts)) {
      if (text === undefined) continue;
      try {
        parsed[name] = { value: JSON.parse(text) };
      } catch (err) {
        parsed[name] = { invalid: err instanceof Error ? err.message : '' };
      }
    }
    return parsed;
  };
  const supplied = suppliedSubMaps(files);
  const readable = supplied.size <= MAX_SUB_MAPS;
  return {
    main: scope(files.documents),
    subMaps: new Map([...supplied].map(([id, texts]) => [id, readable ? scope(texts) : {}])),
  };
}

/**
 * Stage 2: the documents in the format this game reads. A map written in one older format is lifted
 * by `steps`; one with a document of a newer format, with documents of different formats, or of a
 * format the steps do not lift is refused. A document that is no JSON takes no part: it stays for
 * the parse stage to name.
 */
export function liftedDocuments(
  parsed: ParsedMap,
  steps: readonly FormatStep[],
): ParsedMap | Findings<MapRefusal> {
  const values = (scope: ParsedScope): StepScope =>
    Object.fromEntries(
      Object.entries(scope).flatMap(([name, text]) => ('value' in text ? [[name, text.value]] : [])),
    );
  const lifted = liftedMap(
    {
      main: values(parsed.main),
      subMaps: new Map([...parsed.subMaps].map(([id, scope]) => [id, values(scope)])),
    },
    steps,
  );
  if (lifted.kind === 'current') return parsed;
  const refusals = new Findings<MapRefusal>();
  if (lifted.kind === 'newer') {
    const meta = parsed.main.meta;
    const envelope = meta !== undefined && 'value' in meta ? versionEnvelopeOf(meta.value) : null;
    refusals.push(newer({ format: lifted.format, release: envelope?.release ?? '' }));
  } else if (lifted.kind === 'mixed') {
    const [oldest = 0] = lifted.formats;
    refusals.push(
      refusal('version.mixed', WHOLE_MAP, [], { oldest, newest: lifted.formats.at(-1) ?? oldest }),
    );
  } else if (lifted.kind === 'unliftable') {
    refusals.push(refusal('version.unliftable', WHOLE_MAP, [], { format: lifted.format }));
  }
  if (lifted.kind !== 'lifted') return refusals;
  const scope = (documents: StepScope, read: ParsedScope | undefined): ParsedScope => ({
    ...Object.fromEntries(Object.entries(read ?? {}).filter(([, text]) => 'invalid' in text)),
    ...Object.fromEntries(Object.entries(documents).map(([name, value]) => [name, { value }])),
  });
  return {
    main: scope(lifted.map.main, parsed.main),
    subMaps: new Map(
      [...lifted.map.subMaps].map(([id, documents]) => [id, scope(documents, parsed.subMaps.get(id))]),
    ),
  };
}

function newer({ format, release }: VersionEnvelope): MapRefusal {
  return refusal('version.newer', { document: 'meta', subMap: null }, ['header', 'format'], {
    format,
    release,
  });
}

/**
 * Stage 3: every document present and valid JSON, its header naming the document, the map and the
 * sub-map it was read as, and sub-map files exactly for the sub-maps the meta document lists. A
 * listing or a copy with more sub-maps than a map may join is refused before any of them is read. A
 * `room` copy holds no sub-map, so its listing is not compared; neither is a listing that does not
 * parse, which the shape stage names.
 */
export function readDocuments(parsed: ParsedMap, copy: MapFiles['copy']): ReadMap | Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  const read = (
    text: ParsedText | undefined,
    document: MapDocumentKind,
    subMap: string | null,
    map: string | null,
  ): ReadDocument | null => {
    const at = { document, subMap };
    if (text === undefined) return refuse(refusals, 'parse.missingDocument', at, {});
    if ('invalid' in text) return refuse(refusals, 'parse.invalidJson', at, { detail: text.invalid });
    const { value } = text;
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

  const meta = read(parsed.main.meta, 'meta', null, null);
  const map = meta?.header.map ?? null;
  const scope = <Kind extends MapDocumentKind>(
    kinds: readonly Kind[],
    texts: ParsedScope,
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

  const main = scope(MAP_DOCUMENTS, parsed.main, null);
  const supplied = parsed.subMaps;
  const listing = copy === 'room' || meta === null ? null : listedSubMaps(meta);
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
    const parsedId = SubMapId.safeParse(id);
    if (documents !== null && parsedId.success) subMaps.set(parsedId.data, documents);
  }
  if (listed !== null) {
    for (const subMap of supplied.keys()) {
      if (!listed.has(subMap)) refuse(refusals, 'parse.unlistedSubMap', { document: null, subMap }, {});
    }
  }
  return !refusals.empty || main === null ? refusals : { main, subMaps };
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

/** The text `files` hold of the document `kind` of the main map or of `subMap`. */
export function documentText(
  files: MapFiles,
  kind: MapDocumentKind,
  subMap: SubMapId | null,
): string | undefined {
  if (subMap === null) return files.documents[kind];
  return kind === 'meta' ? undefined : suppliedSubMaps(files).get(subMap)?.[kind];
}

/** The files of the sub-maps a copy holds; a room copy holds none. */
function suppliedSubMaps(files: MapFiles): ReadonlyMap<string, DocumentTexts<SubMapDocumentKind>> {
  return files.copy === 'whole' ? files.subMaps : NO_SUB_MAPS;
}

/**
 * What a meta document lists as its sub-maps: how many, and their ids when the listing is short
 * enough to read and parses, null ids for one that does not.
 */
function listedSubMaps(meta: ReadDocument): {
  readonly length: number;
  readonly ids: ReadonlySet<string> | null;
} {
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
