import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BriefingDocument,
  MAP_DOCUMENT_SUFFIXES,
  MetaDocument,
  ScriptDocument,
  StringsDocument,
} from '@open-northland/data/map-format';
import type { ScriptLiftReport } from '@open-northland/map-import';
import { contentDir, mapsDir } from '../helpers.js';

/** A served document of map `id` as its file holds it. */
function servedText(id: string, suffix: string): string {
  return readFileSync(resolve(mapsDir(), `${id}${suffix}`), 'utf8');
}

/** Map `id`'s served script document, as its text and as its schema parses it. */
export function servedScript(id: string): { readonly text: string; readonly document: ScriptDocument } {
  const text = servedText(id, MAP_DOCUMENT_SUFFIXES.script);
  return { text, document: ScriptDocument.parse(JSON.parse(text)) };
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

/** What the content build's import made of each map's script, by map id: the report it wrote over
 *  the source, which no served document shows. */
export function scriptLiftReports(): ReadonlyMap<string, ScriptLiftReport> {
  const path = resolve(contentDir(), 'maps-script-report.json');
  return new Map(Object.entries(JSON.parse(readFileSync(path, 'utf8')) as Record<string, ScriptLiftReport>));
}
