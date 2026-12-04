import {
  MAX_VERSION_DESCRIPTION_CHARS,
  MAX_VERSION_LABEL_CHARS,
  versionEnvelopeOf,
} from '@open-northland/map-format';
import { foldedFileName, safeFileStem } from './file-name.js';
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
  /** The description given with the label (`identity.version.description`), line breaks kept; null
   *  for a version given none. */
  readonly description: string | null;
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
/** The longest title and label a version's file name keeps, each in code points: a design value that
 *  keeps a version's path under a deep profile within Windows' 260 characters. */
export const MAX_LABEL_NAME_CHARS = 60;
/** The most UTF-8 bytes a version's file name takes before a copy's ` (n)` and its extension: the
 *  common file systems' 255 with room for both. */
const MAX_NAME_STEM_BYTES = 240;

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
  const version: Readonly<Record<string, unknown>> = isRecord(identity.version) ? identity.version : {};
  const { label, description } = version;
  const at = isRecord(identity.saved) ? identity.saved.at : undefined;
  const savedAt = typeof at === 'string' && INSTANT.test(at) ? Date.parse(at) : Number.NaN;
  return {
    label:
      typeof label === 'string' && label.length > 0 && label.length <= MAX_VERSION_LABEL_CHARS ? label : null,
    description:
      typeof description === 'string' &&
      description.length > 0 &&
      description.length <= MAX_VERSION_DESCRIPTION_CHARS
        ? description
        : null,
    revision:
      typeof revision === 'number' && Number.isSafeInteger(revision) && revision > 0 ? revision : null,
    savedAt: Number.isFinite(savedAt) ? savedAt : null,
    release: envelope.release,
    mapFormat: envelope.format,
  };
}

/** The title a meta document as JSON gives in the map's own language; null without one. */
export function ownTitleOf(meta: Readonly<Record<string, unknown>>): string | null {
  const { title, language } = meta;
  const own = isRecord(title) && typeof language === 'string' ? title[language] : undefined;
  return typeof own === 'string' && own.length > 0 ? own : null;
}

/** What a version's zip says beyond its listed facts: its map, and the title its file name starts with. */
export type MapZipVersion = MapVersionFacts & {
  readonly mapId: string;
  /** The map's title in its own language; null where the meta document gives none. */
  readonly title: string | null;
};

/** The map a version's zip holds and what it says of itself, its meta document alone inflated; null
 *  for bytes that are no map's zip or a meta document without a format. */
export async function mapZipVersion(bytes: Uint8Array): Promise<MapZipVersion | null> {
  const meta = await readMapZipMeta(bytes);
  if (meta === null) return null;
  let json: unknown;
  try {
    json = JSON.parse(meta.text);
  } catch {
    return null;
  }
  const facts = versionFactsOf(json);
  return facts === null || !isRecord(json) ? null : { ...facts, mapId: meta.mapId, title: ownTitleOf(json) };
}

/** `stem` without its last code points until its UTF-8 takes at most `MAX_NAME_STEM_BYTES`. */
function withinNameBytes(stem: string): string {
  const encoder = new TextEncoder();
  const chars = [...stem];
  while (encoder.encode(chars.join('')).length > MAX_NAME_STEM_BYTES) chars.pop();
  return chars.join('').trimEnd();
}

/** `title` and `part`, each as a file name keeps it, joined by a space into one file name. */
function titledName(title: string | null, part: string): string {
  const titled = [safeFileStem(title ?? '', MAX_LABEL_NAME_CHARS), part].filter((each) => each !== '');
  return `${withinNameBytes(titled.join(' '))}${VERSION_EXTENSION}`;
}

/** The file name of a version the author named: `<title> <label>.zip`, the title in the map's own
 *  language, its revision in place of a label that leaves no file name. */
export function manualVersionName(
  title: string | null,
  label: string | null,
  revision: number | null,
): string {
  const stem = safeFileStem(label ?? '', MAX_LABEL_NAME_CHARS);
  return titledName(title, stem === '' ? `revision ${revision ?? 0}` : stem);
}

/** The file a version is downloaded as: a named one under its name, an automatic one as
 *  `<title> <time> <reason>.zip`. */
export function versionFileName(title: string | null, version: MapVersionEntry): string {
  if (version.kind === 'manual') return manualVersionName(title, version.label, version.revision);
  const file = version.name.split(VERSION_NAME_SEPARATOR).at(-1) ?? version.name;
  return titledName(
    title,
    file.endsWith(VERSION_EXTENSION) ? file.slice(0, -VERSION_EXTENSION.length) : file,
  );
}

const twoDigits = (value: number): string => String(value).padStart(2, '0');

/** The name of an automatic version made at `madeAt`, in the local time of the machine that makes
 *  it for a person to read: `Auto/YYYY-MM-DD HH-mm <reason>.zip`. */
export function autoVersionName(madeAt: Date, reason: AutoVersionReason): string {
  const day = `${madeAt.getFullYear()}-${twoDigits(madeAt.getMonth() + 1)}-${twoDigits(madeAt.getDate())}`;
  const time = `${twoDigits(madeAt.getHours())}-${twoDigits(madeAt.getMinutes())}`;
  return `${AUTO_VERSIONS_FOLDER}${VERSION_NAME_SEPARATOR}${day} ${time} ${AUTO_REASON_WORDS[reason]}${VERSION_EXTENSION}`;
}

/** `name`, or the first of `name (2)`, `name (3)`, ... that none of `taken` holds, case and Unicode
 *  forms folded as macOS and Windows fold them. */
export function freeVersionName(name: string, taken: Iterable<string>): string {
  const held = new Set([...taken].map(foldedFileName));
  const stem = name.endsWith(VERSION_EXTENSION) ? name.slice(0, -VERSION_EXTENSION.length) : name;
  let free = name;
  for (let copy = 2; held.has(foldedFileName(free)); copy++) free = `${stem} (${copy})${VERSION_EXTENSION}`;
  return free;
}

/** The file name `autoVersionName` gives without its extension, with the ` (n)` of `freeVersionName`:
 *  the local time, then the reason's words. */
const AUTO_VERSION_STEM = /^\d{4}-\d{2}-\d{2} \d{2}-\d{2} (.+?)(?: \(\d+\))?$/u;

/** Why the automatic version in file `file` was made, as its name says; null for a name the editor
 *  did not make. */
export function autoReasonOfName(file: string): AutoVersionReason | null {
  const stem = file.endsWith(VERSION_EXTENSION) ? file.slice(0, -VERSION_EXTENSION.length) : '';
  const words = AUTO_VERSION_STEM.exec(stem)?.[1];
  return AUTO_VERSION_REASONS.find((reason) => AUTO_REASON_WORDS[reason] === words) ?? null;
}
