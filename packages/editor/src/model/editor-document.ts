import { AssetId, addsLastStanding, Seat, SubMapId } from '@open-northland/data';
import {
  FolderId,
  type ListingType,
  listedForMultiplayer,
  MAX_EDITOR_DOCUMENT_BYTES,
  MAX_LIST_ENTRIES,
  type ScriptDocument,
  VICTORY_ROW_KINDS,
  writeMapDocument,
} from '@open-northland/map-format';
import { z } from 'zod';
import { declaresVerdict, type Verdict } from '../rules/script/victory-rows.js';
import { MAP_SIDE } from './resize.js';
import { utf8Bytes } from './utf8.js';

/** The version of the editor document this build reads and writes; the map format's version is apart. */
export const EDITOR_FORMAT = 2;
/** The first version of the editor document; one below it is damaged, unless a step starts there. */
export const FIRST_EDITOR_FORMAT = 1;
/** Every `editorFormat` a published release wrote, each with the SHA-256 of its corpus's `SHA256SUMS`.
 *  A released one is frozen: changing the document raises {@link EDITOR_FORMAT} and adds the step from
 *  the version before to {@link EDITOR_FORMAT_STEPS}. The release that ships one adds it with the digest
 *  its writer prints. */
export const RELEASED_EDITOR_FORMATS: Readonly<Record<number, string>> = {
  1: 'ff8f7f1fa2aa171316cd39a7a9bc051940c09443a2dc13d866f44603e057084b',
};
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

/** A side of a fragment, in cells. */
const fragmentSide = z.number().int().min(1).max(MAP_SIDE.most);

/** The cells of the main map a saved fragment covers: `width x height` of them from the terrain cell
 *  index `cell`, its north-west one. The map around them only carries the fragment. */
const FragmentCells = z.strictObject({
  cell: z
    .number()
    .int()
    .min(0)
    .max(MAP_SIDE.most * MAP_SIDE.most - 1),
  width: fragmentSide,
  height: fragmentSide,
});

/**
 * What the editor keeps of a map beside the map's documents, which the game never reads: whether the
 * author makes a skirmish or a scenario, the ending the editor wrote and the folder it wrote that
 * ending's rules into, the warnings the author marked as intended, and for a saved fragment the cells
 * it covers.
 */
export const EditorDocument = z.strictObject({
  editorFormat: z.literal(EDITOR_FORMAT),
  kind: z.enum(MAP_KINDS),
  ending: z.strictObject({ choice: z.enum(ENDING_CHOICES), folder: FolderId.optional() }),
  intended: z.array(IntendedMark).max(MAX_LIST_ENTRIES),
  fragment: FragmentCells.optional(),
});
export type EditorDocument = z.infer<typeof EditorDocument>;

/** One step: a stored editor document of version `from`, as JSON, in the layout of `from + 1`; the
 *  reader sets its `editorFormat`. Pure, and total over what an older build wrote. */
export interface EditorFormatStep {
  readonly from: number;
  readonly lift: (raw: Readonly<Record<string, unknown>>) => Record<string, unknown>;
}

/** The step from each older version, oldest first: a raise of {@link EDITOR_FORMAT} adds the one from
 *  the version before, so no author's marks, kind or ending folder are lost to it. */
export const EDITOR_FORMAT_STEPS: readonly EditorFormatStep[] = [
  // Version 2 adds `fragment`, which no map of version 1 holds.
  { from: 1, lift: (raw) => ({ ...raw }) },
];

/** Why a stored editor document was left out: a newer release wrote it, it is older than the steps
 *  lift or a step failed on it, or it is damaged or over its cap. A caller keeps the stored file and
 *  tells the author. */
export type EditorDocumentDrop = 'newer' | 'unliftable' | 'unreadable';

/** A stored editor document as the editor reads it, an older one lifted, or why it was left out. */
export type ReadEditorDocument =
  | { readonly kind: 'read'; readonly document: EditorDocument }
  | { readonly kind: 'dropped'; readonly reason: EditorDocumentDrop };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `text`, a stored editor document, read by this build: an older version lifted by `steps` one after
 *  another. It names no map, so a map that comes in under a new id keeps its editor's state. */
export function readEditorDocument(
  text: string,
  steps: readonly EditorFormatStep[] = EDITOR_FORMAT_STEPS,
): ReadEditorDocument {
  const dropped = (reason: EditorDocumentDrop) => ({ kind: 'dropped', reason }) as const;
  if (utf8Bytes(text) > MAX_EDITOR_DOCUMENT_BYTES) return dropped('unreadable');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return dropped('unreadable');
  }
  const version = isRecord(raw) ? raw.editorFormat : undefined;
  if (!isRecord(raw) || typeof version !== 'number' || !Number.isSafeInteger(version))
    return dropped('unreadable');
  if (version > EDITOR_FORMAT) return dropped('newer');
  if (version === EDITOR_FORMAT) {
    const parsed = EditorDocument.safeParse(raw);
    return parsed.success ? { kind: 'read', document: parsed.data } : dropped('unreadable');
  }
  // A version below the first that no step starts at is damaged, not older.
  if (version < FIRST_EDITOR_FORMAT && !steps.some((step) => step.from === version))
    return dropped('unreadable');
  let lifted: Readonly<Record<string, unknown>> = raw;
  try {
    for (let from = version; from < EDITOR_FORMAT; from++) {
      const step = steps.find((item) => item.from === from);
      if (step === undefined) return dropped('unliftable');
      lifted = { ...step.lift(lifted), editorFormat: from + 1 };
    }
  } catch {
    // A step meets what an older build or a hand wrote.
    return dropped('unliftable');
  }
  const parsed = EditorDocument.safeParse(lifted);
  return parsed.success ? { kind: 'read', document: parsed.data } : dropped('unliftable');
}

/** The editor document as it is stored, in the map documents' canonical form. */
export function writeEditorDocument(document: EditorDocument): string {
  return writeMapDocument(EditorDocument, document);
}

/**
 * The editor document of a map listed in `types`, whose script is `script`, that holds none: a map
 * listed for multiplayer is a skirmish, any other a scenario. A skirmish's ending is read off its victory table and its rules: a first
 * goods or people row names its choice; the game lets the last seats standing win only where no rule
 * declares a player won or lost and no row counts goods or people, its own last-one-standing rule, any
 * other the author's own. A scenario's ending is the author's own rules.
 */
export function defaultEditorDocument(types: readonly ListingType[], script: ScriptDocument): EditorDocument {
  const kind = listedForMultiplayer(types) ? 'skirmish' : 'scenario';
  return {
    editorFormat: EDITOR_FORMAT,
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
