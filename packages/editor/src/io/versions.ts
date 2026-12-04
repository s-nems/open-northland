import { MAX_REVISION, MAX_VERSION_LABEL_CHARS, type MetaDocument } from '@open-northland/map-format';
import type { SaveStamp } from './save-documents.js';

type Identity = MetaDocument['identity'];

/** What naming a version gives the map: its label and an optional description, both as the author
 *  trimmed them; the revision is the save's. */
export type VersionName = Omit<NonNullable<Identity['version']>, 'revision'>;

/** The version name the author's two fields give: both trimmed, line breaks as `\n`, and no
 *  description where that field is left empty. */
export function versionName(label: string, description: string): VersionName {
  const text = description.replace(/\r\n?/gu, '\n').trim();
  return { label: label.trim(), ...(text === '' ? {} : { description: text }) };
}

/** Whether `identity` names version `name`, its description too, and holds no change since. */
export function namesUnchanged(identity: Identity, name: VersionName): boolean {
  const { version } = identity;
  return (
    version?.label === name.label &&
    version.description === name.description &&
    version.revision === identity.revision
  );
}

/** The number a label ends with, and what comes before it. */
const TRAILING_NUMBER = /^(.*?)(\d+)$/su;

/** The label the editor suggests for a map never given one. */
export const FIRST_VERSION_LABEL = '1.0';

/** Whether `a` and `b` are one version's label: equal once trimmed, as the editor trims a label it
 *  saves, and case kept, as the map format keeps it. A version with no label has none. */
export function sameVersionLabel(a: string | null, b: string | null): boolean {
  return a !== null && b !== null && a.trim() === b.trim();
}

/**
 * The label the editor suggests after `last`: its trailing number one higher, its digits kept at least
 * as wide ("4.0" gives "4.1", "4.0.9" gives "4.0.10", "Beta 3" gives "Beta 4"), and
 * `FIRST_VERSION_LABEL` without a `last`. Empty where `last` ends without a number, or where the next
 * one would not fit a label.
 */
export function nextVersionLabel(last: string | null): string {
  if (last === null) return FIRST_VERSION_LABEL;
  const match = TRAILING_NUMBER.exec(last);
  if (match === null) return '';
  const [, lead = '', digits = ''] = match;
  const next = `${lead}${(BigInt(digits) + 1n).toString().padStart(digits.length, '0')}`;
  return next.length > MAX_VERSION_LABEL_CHARS ? '' : next;
}

/**
 * The identity a restore writes: the content of a version whose identity is `restored` put back over
 * the map now at `current`. The revision only grows: one past the higher of the two. A label follows
 * the content: given at the version's own revision, it is given again at the new one (unchanged since
 * naming); given earlier, it stays that many revisions behind, so the map still reads "label + changes".
 * Its description goes with it.
 * The map keeps its creation, and `stamp` is its save.
 */
export function restoredIdentity(current: Identity, restored: Identity, stamp: SaveStamp): Identity {
  const revision = Math.min(Math.max(current.revision, restored.revision) + 1, MAX_REVISION);
  const named = restored.version;
  const behind = named === undefined ? 0 : restored.revision - named.revision;
  const created = current.created ?? restored.created;
  return {
    revision,
    ...(created === undefined ? {} : { created }),
    saved: stamp,
    ...(named === undefined ? {} : { version: { ...named, revision: Math.max(1, revision - behind) } }),
  };
}
