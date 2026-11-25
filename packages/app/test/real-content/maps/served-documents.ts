import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HALF_CELLS_PER_CELL, MapScript } from '@open-northland/data';
import {
  BriefingDocument,
  MAP_DOCUMENT_SUFFIXES,
  MetaDocument,
  StringsDocument,
} from '@open-northland/data/map-format';
import { type ConversionTables, type LiftedScript, liftScript } from '@open-northland/map-import';
import { mapsDir } from '../helpers.js';

/** A served document of map `id` as its file holds it. */
function servedText(id: string, suffix: string): string {
  return readFileSync(resolve(mapsDir(), `${id}${suffix}`), 'utf8');
}

/** The script the game reads for map `id` today, with its authored units; undefined without one. */
export function servedScript(id: string): MapScript | undefined {
  const path = resolve(mapsDir(), `${id}${MAP_DOCUMENT_SUFFIXES.script}`);
  return existsSync(path) ? MapScript.parse(JSON.parse(readFileSync(path, 'utf8'))) : undefined;
}

/**
 * Map `id`'s script document as the converters lift it, over the content under test: the served
 * script lifted again by the importer's own lift, since no file holds the document while the game
 * reads the script it was lifted from. `cells` is the map's size in cells.
 */
export function liftedScript(
  id: string,
  cells: { readonly width: number; readonly height: number },
  tables: ConversionTables,
): LiftedScript {
  const lattice = { width: cells.width * HALF_CELLS_PER_CELL, height: cells.height * HALF_CELLS_PER_CELL };
  return liftScript({ id, script: servedScript(id), lattice }, tables.script);
}

/** Map `id`'s served meta, strings and briefing documents, each as its text and as its schema parses it. */
export function servedTextDocuments(id: string) {
  const texts = {
    meta: servedText(id, MAP_DOCUMENT_SUFFIXES.meta),
    strings: servedText(id, MAP_DOCUMENT_SUFFIXES.strings),
    briefing: servedText(id, MAP_DOCUMENT_SUFFIXES.briefing),
  };
  return {
    texts,
    meta: MetaDocument.parse(JSON.parse(texts.meta)),
    strings: StringsDocument.parse(JSON.parse(texts.strings)),
    briefing: BriefingDocument.parse(JSON.parse(texts.briefing)),
  };
}
