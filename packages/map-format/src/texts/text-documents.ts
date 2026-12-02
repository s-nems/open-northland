import type { SubMapId } from '@open-northland/data';
import { type DocumentSchema, type PlacedDocument, placedDocument } from '../header.js';
import { MetaDocument } from '../meta.js';
import { BriefingDocument } from './briefing.js';
import { TextsDocument } from './document.js';

/** The documents of a map the game reads in the format's own shape, by kind. */
export interface TextDocuments {
  readonly meta: MetaDocument;
  readonly texts: TextsDocument;
  readonly briefing: BriefingDocument;
}
export type TextDocumentKind = keyof TextDocuments;

const TEXT_DOCUMENT_SCHEMAS: { readonly [K in TextDocumentKind]: DocumentSchema<TextDocuments[K]> } = {
  meta: MetaDocument,
  texts: TextsDocument,
  briefing: BriefingDocument,
};
export const TEXT_DOCUMENT_KINDS = Object.keys(TEXT_DOCUMENT_SCHEMAS) as readonly TextDocumentKind[];

/** `raw` read as map `map`'s own `kind` document, of its sub-map `subMap` where one is named: parsed
 *  by its schema and placed by its header. */
export function placedTextDocument<K extends TextDocumentKind>(
  kind: K,
  raw: unknown,
  map: string,
  subMap: SubMapId | null = null,
): PlacedDocument<TextDocuments[K]> {
  return placedDocument(TEXT_DOCUMENT_SCHEMAS[kind], raw, { document: kind, map, subMap });
}
