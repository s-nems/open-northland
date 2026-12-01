/**
 * A stand-in older format for rehearsing a format change before one exists: format 0, which names
 * the meta document's `title` `caption` and keeps the briefing's pages in the strings document, with
 * no briefing document of its own. Its one step lifts it to format 1.
 */
import {
  documentOfSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapFileSuffix,
  subMapDocumentSuffix,
} from '../../src/map-format/files.js';
import type { MapDocumentKind } from '../../src/map-format/header.js';
import type { FormatStep, StepScope } from '../../src/map-format/migrate/steps.js';

export const REHEARSAL_FORMAT = 0;

type Json = Readonly<Record<string, unknown>>;
const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `document` with its header in `format`; anything that is no document is left as it is. */
function inFormat(document: unknown, format: number): unknown {
  return isRecord(document) && isRecord(document.header)
    ? { ...document, header: { ...document.header, format } }
    : document;
}

function renamed(document: unknown, from: string, to: string): unknown {
  if (!isRecord(document) || !(from in document)) return document;
  const { [from]: value, ...rest } = document;
  return { ...rest, [to]: value };
}

/** One scope written back in the rehearsal format. */
function lowerScope(scope: StepScope): StepScope {
  const { briefing, strings, meta, ...rest } = scope;
  const pages = isRecord(briefing) ? briefing.pages : undefined;
  const documents: Record<string, unknown> = { ...rest };
  if (strings !== undefined) documents.strings = isRecord(strings) ? { ...strings, pages } : strings;
  if (meta !== undefined) documents.meta = renamed(meta, 'title', 'caption');
  return Object.fromEntries(
    Object.entries(documents).map(([name, document]) => [name, inFormat(document, REHEARSAL_FORMAT)]),
  );
}

function liftScope(scope: StepScope): StepScope {
  const { strings, meta, ...rest } = scope;
  const documents: Record<string, unknown> = { ...rest };
  if (meta !== undefined) documents.meta = renamed(meta, 'caption', 'title');
  if (isRecord(strings)) {
    const { pages, ...texts } = strings;
    documents.strings = texts;
    if (isRecord(strings.header)) {
      documents.briefing = { header: { ...strings.header, document: 'briefing' }, pages };
    }
  } else if (strings !== undefined) documents.strings = strings;
  return Object.fromEntries(
    Object.entries(documents).map(([name, document]) => [name, inFormat(document, REHEARSAL_FORMAT + 1)]),
  );
}

/** The documents of a format 1 map, as JSON by scope and name, as the rehearsal format holds them. */
export function inRehearsalFormat<Scope extends StepScope>(scope: Scope): StepScope {
  return lowerScope(scope);
}

/** A format 1 map's stored documents, their texts by suffix, as a store holds the same map in the
 *  rehearsal format: without the briefing documents. */
export function rehearsalTexts(texts: ReadonlyMap<MapFileSuffix, string>): Map<MapFileSuffix, string> {
  const scopes = new Map<string | null, Record<string, unknown>>();
  for (const [suffix, text] of texts) {
    const place = documentOfSuffix(suffix);
    if (place === null) continue;
    scopes.set(place.subMap, { ...scopes.get(place.subMap), [place.document]: JSON.parse(text) });
  }
  const stored = new Map<MapFileSuffix, string>();
  for (const [subMap, scope] of scopes) {
    for (const [name, document] of Object.entries(lowerScope(scope))) {
      const kind = name as MapDocumentKind;
      const suffix =
        subMap === null || kind === 'meta'
          ? MAP_DOCUMENT_SUFFIXES[kind]
          : subMapDocumentSuffix(subMap as `s${number}`, kind);
      stored.set(suffix, JSON.stringify(document));
    }
  }
  return stored;
}

export const REHEARSAL_STEP: FormatStep = {
  from: REHEARSAL_FORMAT,
  lift: ({ main, subMaps }) => ({
    main: liftScope(main),
    subMaps: new Map([...subMaps].map(([id, scope]) => [id, liftScope(scope)])),
  }),
};
