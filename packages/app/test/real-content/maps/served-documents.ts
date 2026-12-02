import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BriefingDocument,
  MAP_DOCUMENT_SUFFIXES,
  MetaDocument,
  mapIdOfStem,
  ScriptDocument,
  TextsDocument,
} from '@open-northland/data/map-format';
import type { ScriptLiftReport } from '@open-northland/map-import';
import { mapsDir } from '../helpers.js';

/** A served document of map `id` as its file holds it. */
function servedText(id: string, suffix: string): string {
  return readFileSync(resolve(mapsDir(), `${id}${suffix}`), 'utf8');
}

/** Map `id`'s served script document, as its text and as its schema parses it. */
export function servedScript(id: string): { readonly text: string; readonly document: ScriptDocument } {
  const text = servedText(id, MAP_DOCUMENT_SUFFIXES.script);
  return { text, document: ScriptDocument.parse(JSON.parse(text)) };
}

/** The served meta, texts and briefing documents of `id`, a map's or a sub-map's stem, each as its
 *  file's text (`files`) and as its schema parses it; a sub-map's meta is its map's. */
export function servedTextDocuments(id: string) {
  const files = {
    meta: servedText(mapIdOfStem(id), MAP_DOCUMENT_SUFFIXES.meta),
    texts: servedText(id, MAP_DOCUMENT_SUFFIXES.texts),
    briefing: servedText(id, MAP_DOCUMENT_SUFFIXES.briefing),
  };
  return {
    files,
    meta: MetaDocument.parse(JSON.parse(files.meta)),
    texts: TextsDocument.parse(JSON.parse(files.texts)),
    briefing: BriefingDocument.parse(JSON.parse(files.briefing)),
  };
}

/** Where a pipeline run wrote what its import made of each map's script: `test:pipeline` names it. */
const SCRIPT_REPORT = process.env.ON_SCRIPT_REPORT;

/** Whether this run has the import's report, which only a run of the pipeline over the pack writes. */
export function hasScriptLiftReports(): boolean {
  return SCRIPT_REPORT !== undefined && SCRIPT_REPORT !== '';
}

/** What the import made of each map's script, by map id: the report over the source, which no
 *  served document shows. */
export function scriptLiftReports(): ReadonlyMap<string, ScriptLiftReport> {
  if (SCRIPT_REPORT === undefined) throw new Error('ON_SCRIPT_REPORT names no script report');
  const reports = JSON.parse(readFileSync(SCRIPT_REPORT, 'utf8')) as Record<string, ScriptLiftReport>;
  return new Map(Object.entries(reports));
}
