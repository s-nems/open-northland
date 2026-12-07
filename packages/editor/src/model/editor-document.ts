import { AssetId, addsLastStanding, Seat, SubMapId } from '@open-northland/data';
import {
  FolderId,
  type ListingType,
  listedForMultiplayer,
  MAX_EDITOR_DOCUMENT_BYTES,
  MAX_LIST_ENTRIES,
  MapId,
  type ScriptDocument,
  VICTORY_ROW_KINDS,
  writeMapDocument,
} from '@open-northland/map-format';
import { z } from 'zod';
import { declaresVerdict, type Verdict } from '../rules/script/victory-rows.js';

/** The version of the editor document this build reads and writes; the map format's version is apart. */
export const EDITOR_FORMAT = 1;
/** Every `editorFormat` a published release wrote, each with the SHA-256 of its corpus's `SHA256SUMS`.
 *  A released one is frozen: an editor drops a document of another version, so changing the document
 *  raises {@link EDITOR_FORMAT}. The release that ships one adds it with the digest its writer prints. */
export const RELEASED_EDITOR_FORMATS: Readonly<Record<number, string>> = {};
/** The highest `editorFormat` a published release wrote, 0 while none has. */
export const RELEASED_EDITOR_FORMAT: number = Math.max(
  0,
  ...Object.keys(RELEASED_EDITOR_FORMATS).map(Number),
);

/** The longest check id an intended mark holds, in characters. */
const MAX_CHECK_CHARS = 64;
/** The longest id an intended mark's target names, in characters: an id of the map format. */
const MAX_TARGET_ID_CHARS = 64;

/** The kinds of map the editor makes. */
export const MAP_KINDS = ['skirmish', 'scenario'] as const;

/** How the main map's match ends, as the editor offers it. */
const ENDING_CHOICES = ['eliminate', 'goods', 'inhabitants', 'soldiers', 'timeLimit', 'ownRules'] as const;

/** What an intended mark is about in its scope: the map, a seat, a terrain cell by its index, a thing
 *  by its id, or an asset, which is map-wide. */
const MarkTarget = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('map') }),
  z.strictObject({ kind: z.literal('seat'), seat: Seat }),
  z.strictObject({ kind: z.literal('cell'), cell: z.number().int().min(0) }),
  z.strictObject({ kind: z.literal('id'), id: z.string().min(1).max(MAX_TARGET_ID_CHARS) }),
  z.strictObject({ kind: z.literal('asset'), asset: AssetId }),
]);

/** A warning the author marked „Tak ma być”: the check that raises it and what it is about, on a
 *  sub-map where `subMap` names one. */
const IntendedMark = z.strictObject({
  check: z.string().min(1).max(MAX_CHECK_CHARS),
  subMap: SubMapId.optional(),
  target: MarkTarget,
});
export type IntendedMark = z.infer<typeof IntendedMark>;

/**
 * What the editor keeps of a map beside the map's documents, which the game never reads: whether the
 * author makes a skirmish or a scenario, the ending the editor wrote and the folder it wrote that
 * ending's rules into, and the warnings the author marked as intended.
 */
export const EditorDocument = z.strictObject({
  editorFormat: z.literal(EDITOR_FORMAT),
  map: MapId,
  kind: z.enum(MAP_KINDS),
  ending: z.strictObject({ choice: z.enum(ENDING_CHOICES), folder: FolderId.optional() }),
  intended: z.array(IntendedMark).max(MAX_LIST_ENTRIES),
});
export type EditorDocument = z.infer<typeof EditorDocument>;

/** The bytes `text` takes as UTF-8, the unit the cap counts: a UTF-16 unit takes one to three. */
function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < UTF8_TWO ? 1 : code < UTF8_THREE ? 2 : code < UTF8_FOUR ? 3 : 4;
  }
  return bytes;
}
/** The first code points UTF-8 writes in two, three and four bytes. */
const UTF8_TWO = 0x80;
const UTF8_THREE = 0x800;
const UTF8_FOUR = 0x10000;

/** The version a stored editor document names, read before the rest of it. */
const EditorEnvelope = z.object({ editorFormat: z.number().int() });

/** A stored editor document as the editor reads it: its document, or why it was dropped. */
export type ReadEditorDocument =
  | { readonly kind: 'read'; readonly document: EditorDocument }
  | { readonly kind: 'dropped'; readonly reason: 'newer' | 'unreadable' };

/** `text`, map `map`'s stored editor document, read by this build: a newer version, a document over
 *  the cap and one that does not read as this version's are dropped. One that names another map is
 *  read as `map`'s, since a map that comes in under a new id keeps its editor's state. */
export function readEditorDocument(text: string, map: string): ReadEditorDocument {
  const unreadable = { kind: 'dropped', reason: 'unreadable' } as const;
  if (utf8Bytes(text) > MAX_EDITOR_DOCUMENT_BYTES) return unreadable;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return unreadable;
  }
  const envelope = EditorEnvelope.safeParse(raw);
  if (envelope.success && envelope.data.editorFormat > EDITOR_FORMAT)
    return { kind: 'dropped', reason: 'newer' };
  const parsed = EditorDocument.safeParse(raw);
  return parsed.success ? { kind: 'read', document: { ...parsed.data, map } } : unreadable;
}

/** The editor document as it is stored, in the map documents' canonical form. */
export function writeEditorDocument(document: EditorDocument): string {
  return writeMapDocument(EditorDocument, document);
}

/**
 * The editor document of map `map`, listed in `types`, whose script is `script`, that holds none: a map
 * listed for multiplayer is a skirmish, any other a scenario. A skirmish's ending is read off its victory table and its rules: a first
 * goods or people row names its choice; the game lets the last seats standing win only where no rule
 * declares a player won or lost and no row counts goods or people, its own last-one-standing rule, any
 * other the author's own. A scenario's ending is the author's own rules.
 */
export function defaultEditorDocument(
  map: MapId,
  types: readonly ListingType[],
  script: ScriptDocument,
): EditorDocument {
  const kind = listedForMultiplayer(types) ? 'skirmish' : 'scenario';
  return {
    editorFormat: EDITOR_FORMAT,
    map,
    kind,
    ending: { choice: kind === 'skirmish' ? skirmishEnding(script) : 'ownRules' },
    intended: [],
  };
}

function skirmishEnding(script: ScriptDocument): EditorDocument['ending']['choice'] {
  const [first] = script.victory;
  if (first?.kind === 'goods') return 'goods';
  if (first?.kind === 'inhabitants') return first.soldiers ? 'soldiers' : 'inhabitants';
  const rules = script.folders.flatMap((folder) => folder.rules);
  const declares = (verdict: Verdict): boolean => rules.some((rule) => declaresVerdict(rule, verdict));
  const rows = script.victory.map((row) => ({ kind: VICTORY_ROW_KINDS[row.kind] }));
  return addsLastStanding(rows, { won: declares('won'), failed: declares('lost') })
    ? 'eliminate'
    : 'ownRules';
}
