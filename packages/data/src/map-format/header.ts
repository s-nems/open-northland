import { z } from 'zod';
import { SubMapId } from '../schema/maps/ids.js';
import { MapId } from './ids.js';
import { MAP_FORMAT_VERSION } from './version.js';

export const MAP_DOCUMENTS = ['terrain', 'script', 'meta', 'texts', 'briefing'] as const;
export type MapDocumentKind = (typeof MAP_DOCUMENTS)[number];

/** A document's header in the shape every format version keeps, so a reader can place a document and
 *  read its version before it checks the rest. */
export const Header = z.strictObject({
  document: z.enum(MAP_DOCUMENTS),
  /** The `MAP_FORMAT_VERSION` the document was written in. */
  format: z.number().int().min(1),
  map: MapId,
  /** Present exactly on a sub-map's documents. */
  subMap: SubMapId.optional(),
});
export type Header = z.infer<typeof Header>;

/** The header of a `document` written in the current version. */
export function documentHeader<const Kind extends MapDocumentKind>(document: Kind) {
  return Header.extend({ document: z.literal(document), format: z.literal(MAP_FORMAT_VERSION) });
}

/** Where a document is read: the document it must be, its map, and its sub-map, null on the main map. */
export interface DocumentPlace {
  readonly document: MapDocumentKind;
  readonly map: MapId;
  readonly subMap: string | null;
}

/** The first field in which a header differs from the place it was read at; null stands for the main map. */
export interface HeaderMismatch {
  readonly field: 'document' | 'map' | 'subMap';
  readonly expected: string | null;
  readonly found: string | null;
}

/** How `header` differs from the header `expected` names, or null when it does not. Formats are not
 *  compared: the version check owns them. */
export function headerMismatch(header: Header, expected: DocumentPlace): HeaderMismatch | null {
  if (header.document !== expected.document) {
    return { field: 'document', expected: expected.document, found: header.document };
  }
  if (header.map !== expected.map) return { field: 'map', expected: expected.map, found: header.map };
  const subMap = header.subMap ?? null;
  if (subMap !== expected.subMap) return { field: 'subMap', expected: expected.subMap, found: subMap };
  return null;
}

/** A document read on its own: as its schema parses it when its header places it where it was read,
 *  otherwise what is wrong with it. */
export type PlacedDocument<Doc> =
  | { readonly ok: true; readonly document: Doc }
  | { readonly ok: false; readonly problem: string };

/** The schema a document of one kind parses by. */
export type DocumentSchema<Doc> = z.ZodType<Doc>;

/** `raw` read as the document `place` names, by `schema`. */
export function placedDocument<Doc extends { readonly header: Header }>(
  schema: DocumentSchema<Doc>,
  raw: unknown,
  place: DocumentPlace,
): PlacedDocument<Doc> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, problem: z.prettifyError(parsed.error) };
  const misplaced = headerMismatch(parsed.data.header, place);
  if (misplaced === null) return { ok: true, document: parsed.data };
  return { ok: false, problem: `its header names ${misplaced.field} ${misplaced.found ?? 'none'}` };
}
