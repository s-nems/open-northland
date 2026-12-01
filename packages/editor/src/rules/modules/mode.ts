import type { Language } from '@open-northland/data';
import {
  MAX_DESCRIPTION_CHARS,
  MAX_TITLE_CHARS,
  MapId,
  type MetaDocument,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import type { CatalogueText, EditableMeta } from '../../model/index.js';
import { withWords } from '../../texts/records.js';
import type { MetaScriptEdit } from '../script/edit.js';
import { ruleEdit } from '../script/rules.js';

// The mode of this map (the „Tryb tej mapy” form of the Mechaniki tab, MAP-FORMAT.md `listing.mode`): the
// map is another map played by other rules, and the menu lists it with that map under the mode's name.
// It lives in the meta document, so each edit changes the meta document and leaves the script as it is.

export type Mode = NonNullable<MetaDocument['listing']['mode']>;

/** Why an edit of the mode left the meta document as it was: its name would hold no language. */
export type ModeRefusal = 'nameNeeded';

export type ModeEdit = MetaScriptEdit & { readonly refused: ModeRefusal | null };

/** The undo steps of the mode form, each a key under `rules.addons.mode.steps`. */
export type ModeStepName = 'on' | 'off' | 'of' | 'title' | 'description';

/** The longest title and description a mode holds, as the meta document's own. */
const LONGEST: Readonly<Record<'title' | 'description', number>> = {
  title: MAX_TITLE_CHARS,
  description: MAX_DESCRIPTION_CHARS,
};

function modeStep(step: ModeStepName): CatalogueText {
  return { key: `rules.addons.mode.steps.${step}`, params: {} };
}

/** The meta document with `mode`, or without one for null. */
function withMode(meta: EditableMeta, mode: Mode | null): EditableMeta {
  const { mode: _, ...listing } = meta.listing;
  return { ...meta, listing: mode === null ? listing : { ...listing, mode } };
}

function modeEdit(
  script: ScriptDocument,
  meta: EditableMeta,
  next: EditableMeta,
  step: ModeStepName,
): ModeEdit {
  return { ...ruleEdit(script, script, modeStep(step)), baseMeta: meta, meta: next, refused: null };
}

/** The mode of `meta`; throws for a map that is no mode, which no edit of the mode is made on. */
function modeOf(meta: EditableMeta): Mode {
  const mode = meta.listing.mode;
  if (mode === undefined) throw new Error('rules: the map is no mode of another map');
  return mode;
}

/** A mode to switch on, of map `of` (empty while the author has not picked one), named as this map is
 *  titled; by default of the map this one was copied from. */
export function blankMode(meta: EditableMeta, of: string = meta.origin.copyOf?.map ?? ''): Mode {
  return { of, title: { ...meta.title } };
}

/** Switches the mode on with `mode`, which a form kept or {@link blankMode} made, or off for null; a
 *  mode that is on already stays as it is. */
export function switchMode(script: ScriptDocument, meta: EditableMeta, mode: Mode | null): ModeEdit {
  // A mode without a map names the map's own rules among its modes, as an imported base map may.
  if (mode?.of !== undefined) assertModeOf(meta, mode.of);
  const on = meta.listing.mode !== undefined;
  const next = on === (mode !== null) ? meta : withMode(meta, mode);
  return modeEdit(script, meta, next, mode === null ? 'off' : 'on');
}

/** Throws for a map this one cannot be a mode of, which the form never offers: no map id, or itself. */
function assertModeOf(meta: EditableMeta, of: string): void {
  if (!MapId.safeParse(of).success || of === meta.header.map)
    throw new RangeError(`rules: no map ${of} to be a mode of`);
}

/** The map is a mode of map `of`. */
export function setModeOf(script: ScriptDocument, meta: EditableMeta, of: string): ModeEdit {
  assertModeOf(meta, of);
  const mode = modeOf(meta);
  return modeEdit(script, meta, mode.of === of ? meta : withMode(meta, { ...mode, of }), 'of');
}

/**
 * The mode's title or its description reads `typed` in `language`, its ends trimmed. An emptied
 * description takes out that language and, when it was the last, the description; the title keeps its
 * last language (`nameNeeded`).
 */
export function setModeText(
  script: ScriptDocument,
  meta: EditableMeta,
  line: 'title' | 'description',
  language: Language,
  typed: string,
): ModeEdit {
  const text = typed.trim();
  if (text.length > LONGEST[line])
    throw new RangeError(`rules: a mode's ${line} holds ${LONGEST[line]} at most`);
  const mode = modeOf(meta);
  if ((mode[line]?.[language] ?? '') === text) return modeEdit(script, meta, meta, line);
  const words = withWords(mode[line] ?? {}, language, text);
  const written = Object.keys(words).length === 0 ? undefined : words;
  if (line === 'title') {
    if (written === undefined) return { ...modeEdit(script, meta, meta, line), refused: 'nameNeeded' };
    return modeEdit(script, meta, withMode(meta, { ...mode, title: written }), line);
  }
  const { description: _, ...titled } = mode;
  return modeEdit(
    script,
    meta,
    withMode(meta, written === undefined ? titled : { ...titled, description: written }),
    line,
  );
}
