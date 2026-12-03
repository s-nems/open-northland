import { MAX_VERSION_LABEL_CHARS, versionEnvelopeOf } from '@open-northland/map-format';
import { safeFileStem } from './file-name.js';
import { readMapZipMeta } from './map-zip.js';

/** Why the editor made a version on its own: the first change of an editing session, or before a
 *  restore, an import or a format migration replaces the map. */
export const AUTO_VERSION_REASONS = ['session', 'beforeRestore', 'beforeImport', 'beforeMigration'] as const;
export type AutoVersionReason = (typeof AUTO_VERSION_REASONS)[number];

/** A version the author named, or one the editor made on its own for a reason. */
export type VersionKind =
  | { readonly kind: 'manual' }
  | { readonly kind: 'auto'; readonly reason: AutoVersionReason };

/** What a version's zip says of itself, read from its meta document without the schema, which a
 *  newer format's may not pass. */
export interface MapVersionFacts {
  /** The author's label (`identity.version.label`); null for a map given none. */
  readonly label: string | null;
  /** `identity.revision`; null where the document holds none. */
  readonly revision: number | null;
  /** `identity.saved.at`, ms since the epoch; null where the document holds none. */
  readonly savedAt: number | null;
  /** The release that saved it, empty where it names none (`VersionEnvelope`). */
  readonly release: string;
  readonly mapFormat: number;
}

/** One stored version of a map, as a list shows it without reading its zip. */
export type MapVersionEntry = VersionKind &
  MapVersionFacts & {
    /** Unique among the versions of its map, and the key they are read and removed by: the file name,
     *  under `Auto/` for an automatic version. */
    readonly name: string;
    /** When the version was made, ms since the epoch. */
    readonly madeAt: number;
    /** The bytes of its zip. */
    readonly size: number;
  };

/** The folder automatic versions lie in beside the named ones, and the separator of their names. */
export const AUTO_VERSIONS_FOLDER = 'Auto';
export const VERSION_NAME_SEPARATOR = '/';
export const VERSION_EXTENSION = '.zip';
/** The longest label a version's file name keeps, in code points: a design value that keeps a path
 *  under a deep profile and a 128-character map id within Windows' 260 characters. */
const MAX_LABEL_NAME_CHARS = 60;

/** How an automatic version's file name says why it was made. */
const AUTO_REASON_WORDS: Readonly<Record<AutoVersionReason, string>> = {
  session: 'session',
  beforeRestore: 'before restore',
  beforeImport: 'before import',
  beforeMigration: 'before migration',
};

/** A UTC instant to the second, as a meta document writes it. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The facts of a meta document as JSON; null for one without a format. */
function versionFactsOf(meta: unknown): MapVersionFacts | null {
  const envelope = versionEnvelopeOf(meta);
  if (envelope === null || !isRecord(meta)) return null;
  const identity = isRecord(meta.identity) ? meta.identity : {};
  const { revision } = identity;
  const label = isRecord(identity.version) ? identity.version.label : undefined;
  const at = isRecord(identity.saved) ? identity.saved.at : undefined;
  const savedAt = typeof at === 'string' && INSTANT.test(at) ? Date.parse(at) : Number.NaN;
  return {
    label:
      typeof label === 'string' && label.length > 0 && label.length <= MAX_VERSION_LABEL_CHARS ? label : null,
    revision:
      typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0 ? revision : null,
    savedAt: Number.isFinite(savedAt) ? savedAt : null,
    release: envelope.release,
    mapFormat: envelope.format,
  };
}

/** The map a version's zip holds and what it says of itself, its meta document alone inflated; null
 *  for bytes that are no map's zip or a meta document without a format. */
export async function mapZipVersion(
  bytes: Uint8Array,
): Promise<(MapVersionFacts & { readonly mapId: string }) | null> {
  const meta = await readMapZipMeta(bytes);
  if (meta === null) return null;
  let json: unknown;
  try {
    json = JSON.parse(meta.text);
  } catch {
    return null;
  }
  const facts = versionFactsOf(json);
  return facts === null ? null : { ...facts, mapId: meta.mapId };
}

/** The file name of a version the author named: its label, or its revision where the label leaves no
 *  file name. */
export function manualVersionName(label: string | null, revision: number | null): string {
  const stem = safeFileStem(label ?? '', MAX_LABEL_NAME_CHARS);
  return `${stem === '' ? `revision ${revision ?? 0}` : stem}${VERSION_EXTENSION}`;
}

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** The name of an automatic version made at `madeAt`, in the local time of the machine that makes
 *  it for a person to read: `Auto/YYYY-MM-DD HH-mm <reason>.zip`. */
export function autoVersionName(madeAt: Date, reason: AutoVersionReason): string {
  const day = `${madeAt.getFullYear()}-${twoDigits(madeAt.getMonth() + 1)}-${twoDigits(madeAt.getDate())}`;
  const time = `${twoDigits(madeAt.getHours())}-${twoDigits(madeAt.getMinutes())}`;
  return `${AUTO_VERSIONS_FOLDER}${VERSION_NAME_SEPARATOR}${day} ${time} ${AUTO_REASON_WORDS[reason]}${VERSION_EXTENSION}`;
}

/** A name as the file systems that fold case and Unicode forms compare it. */
const folded = (name: string): string => name.normalize('NFC').toLowerCase();

/** `name`, or the first of `name (2)`, `name (3)`, ... that none of `taken` holds, case and Unicode
 *  forms folded as macOS and Windows fold them. */
export function freeVersionName(name: string, taken: Iterable<string>): string {
  const held = new Set([...taken].map(folded));
  const stem = name.endsWith(VERSION_EXTENSION) ? name.slice(0, -VERSION_EXTENSION.length) : name;
  let free = name;
  for (let copy = 2; held.has(folded(free)); copy++) free = `${stem} (${copy})${VERSION_EXTENSION}`;
  return free;
}

/** Why the automatic version in file `file` was made, as its name says; null for a name the editor
 *  did not make. */
export function autoReasonOfName(file: string): AutoVersionReason | null {
  const stem = file.endsWith(VERSION_EXTENSION) ? file.slice(0, -VERSION_EXTENSION.length) : null;
  if (stem === null) return null;
  const unnumbered = stem.replace(/ \(\d+\)$/, '');
  return AUTO_VERSION_REASONS.find((reason) => unnumbered.endsWith(` ${AUTO_REASON_WORDS[reason]}`)) ?? null;
}
