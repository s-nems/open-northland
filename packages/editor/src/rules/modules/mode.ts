import type { Language } from '@open-northland/data';
import {
  MAX_DESCRIPTION_CHARS,
  MAX_TITLE_CHARS,
  MapId,
  type MetaDocument,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import type { CatalogueText } from '../../model/index.js';
import { withWords } from '../../texts/records.js';
import type { MetaScriptEdit } from '../script/edit.js';
import { ruleEdit } from '../script/rules.js';

// The mode of this map (the „Tryb tej mapy” form of the Dodatki tab, FORMAT.md `listing.mode`): the
// map is another map played by other rules, and the menu lists it with that map under the mode's name.
// It lives in the meta document, so each edit changes the meta document and leaves the script as it is.

export type Mode = NonNullable<MetaDocument['listing']['mode']>;

/** Why an edit of the mode left the meta document as it was: its name would hold no language. */
export type ModeRefusal = 'nameNeeded';

export type ModeEdit = MetaScriptEdit & { readonly refused: ModeRefusal | null };

/** The undo steps of the mode form, each a key under `rules.addons.mode.steps`. */
export type ModeStepName = 'on' | 'off' | 'of' | 'name' | 'detail';

/** The longest name and line a mode holds, as the meta document's title and description. */
const LONGEST: Readonly<Record<'name' | 'detail', number>> = {
  name: MAX_TITLE_CHARS,
  detail: MAX_DESCRIPTION_CHARS,
};

function modeStep(step: ModeStepName): CatalogueText {
  return { key: `rules.addons.mode.steps.${step}`, params: {} };
}

/** The meta document with `mode`, or without one for null. */
function withMode(meta: MetaDocument, mode: Mode | null): MetaDocument {
  const { mode: _, ...listing } = meta.listing;
  return { ...meta, listing: mode === null ? listing : { ...listing, mode } };
}

function modeEdit(
  script: ScriptDocument,
  meta: MetaDocument,
  next: MetaDocument,
  step: ModeStepName,
): ModeEdit {
  return { ...ruleEdit(script, script, modeStep(step)), baseMeta: meta, meta: next, refused: null };
}

/** The mode of `meta`; throws for a map that is no mode, which no edit of the mode is made on. */
function modeOf(meta: MetaDocument): Mode {
  const mode = meta.listing.mode;
  if (mode === undefined) throw new Error('rules: the map is no mode of another map');
  return mode;
}

/**
 * A mode to switch on: of the map this one was copied from, or else of the first of `maps` other than
 * this one, named as this map is titled. Null when there is no map to be a mode of.
 */
export function blankMode(meta: MetaDocument, maps: readonly string[]): Mode | null {
  const own = meta.identity.id;
  const of = meta.origin.copyOf ?? maps.find((id) => id !== own && MapId.safeParse(id).success);
  return of === undefined ? null : { of, name: { ...meta.title } };
}

/** Switches the mode on with `mode`, which a form kept or {@link blankMode} made, or off for null; a
 *  mode that is on already stays as it is. */
export function switchMode(script: ScriptDocument, meta: MetaDocument, mode: Mode | null): ModeEdit {
  const on = meta.listing.mode !== undefined;
  const next = on === (mode !== null) ? meta : withMode(meta, mode);
  return modeEdit(script, meta, next, mode === null ? 'off' : 'on');
}

/** The map is a mode of map `of`. */
export function setModeOf(script: ScriptDocument, meta: MetaDocument, of: string): ModeEdit {
  if (!MapId.safeParse(of).success || of === meta.identity.id)
    throw new RangeError(`rules: no map ${of} to be a mode of`);
  const mode = modeOf(meta);
  return modeEdit(script, meta, mode.of === of ? meta : withMode(meta, { ...mode, of }), 'of');
}

/**
 * The mode's name or its line about it reads `typed` in `language`, its ends trimmed. An emptied line
 * takes out that language and, when it was the last, the line; the name keeps its last language
 * (`nameNeeded`).
 */
export function setModeText(
  script: ScriptDocument,
  meta: MetaDocument,
  line: 'name' | 'detail',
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
  if (line === 'name') {
    if (written === undefined) return { ...modeEdit(script, meta, meta, line), refused: 'nameNeeded' };
    return modeEdit(script, meta, withMode(meta, { ...mode, name: written }), line);
  }
  const { detail: _, ...named } = mode;
  return modeEdit(
    script,
    meta,
    withMode(meta, written === undefined ? named : { ...named, detail: written }),
    line,
  );
}
