import { MAP_FORMAT_VERSION, MAX_VERSION_LABEL_CHARS, mapVersion } from '@open-northland/map-format';
import type { MapVersionEntry, VersionKind } from '@open-northland/map-import/map-versions';
import { mapVersionText } from '../../content/map/version-text.js';
import { type EditorMessages, joinSentences } from '../../i18n/editor/index.js';
import { countText, formatMessage, formatNumber } from '../../i18n/index.js';
import { importFailureText } from '../map-file/refusal.js';
import type { StoredIdentity } from '../save/saver.js';
import { saveCause } from '../shell/top/save-view.js';
import type { NameOutcome, RestoreResult, VersionAsMap } from './open-map.js';
import type { VersionPut } from './store.js';

/** The words the panel's texts are made of: its own, the save state's and the map file's. */
export interface PanelWords {
  readonly versions: EditorMessages['versions'];
  readonly save: EditorMessages['shell']['save'];
  readonly mapFile: EditorMessages['mapFile'];
  readonly shell: Pick<EditorMessages['shell'], 'sentenceJoint'>;
}

/** One version as the panel lists it. */
export interface VersionRow {
  readonly name: string;
  readonly kind: VersionKind['kind'];
  /** The label, or why the editor made it. */
  readonly title: string;
  readonly badge: string;
  /** When it was made, the release that made it, its size, and its map format where that is not this
   *  build's. */
  readonly facts: string;
  /** What a question names it by: the label, or the reason with the date. */
  readonly called: string;
  /** Why it can be neither restored nor opened, for a version of a newer format; null otherwise. */
  readonly newer: string | null;
}

/** The versions of the open map, named and automatic apart, the newest first in each. */
export interface VersionList {
  readonly named: readonly VersionRow[];
  readonly auto: readonly VersionRow[];
  /** What they take together; null without any. */
  readonly total: string | null;
}

const BYTES_PER_KIB = 1024;
const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;
/** Digits a size in MiB shows after the decimal point. */
const MIB_DIGITS = 1;

/** `bytes` in KiB under a MiB, never below one, and in MiB to a tenth from there. */
export function sizeText(bytes: number, words: EditorMessages['versions']): string {
  if (bytes < BYTES_PER_MIB)
    return formatMessage(words.kib, { size: formatNumber(Math.max(1, Math.round(bytes / BYTES_PER_KIB))) });
  return formatMessage(words.mib, { size: formatNumber(bytes / BYTES_PER_MIB, MIB_DIGITS) });
}

/** The rows of `entries`, as listed newest first, with dates in `tag`'s language. */
export function versionList(
  entries: readonly MapVersionEntry[],
  words: EditorMessages['versions'],
  tag: string,
  currentFormat: number = MAP_FORMAT_VERSION,
): VersionList {
  const dated = new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeStyle: 'short' });
  const rows = entries.map((entry): VersionRow => {
    const date = dated.format(new Date(entry.madeAt));
    const title =
      entry.kind === 'auto'
        ? words.reason[entry.reason]
        : (entry.label ?? formatMessage(words.revision, { revision: entry.revision ?? 0 }));
    const facts = [
      date,
      ...(entry.release === '' ? [] : [formatMessage(words.release, { release: entry.release })]),
      sizeText(entry.size, words),
      ...(entry.mapFormat === currentFormat
        ? []
        : [formatMessage(words.format, { format: entry.mapFormat })]),
    ];
    return {
      name: entry.name,
      kind: entry.kind,
      title,
      badge: words.kind[entry.kind],
      facts: facts.join(' · '),
      called: entry.kind === 'auto' ? formatMessage(words.autoCalled, { reason: title, date }) : title,
      newer:
        entry.mapFormat > currentFormat ? formatMessage(words.newerTip, { format: entry.mapFormat }) : null,
    };
  });
  const bytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  return {
    named: rows.filter((row) => row.kind === 'manual'),
    auto: rows.filter((row) => row.kind === 'auto'),
    total: entries.length === 0 ? null : formatMessage(words.total, { size: sizeText(bytes, words) }),
  };
}

/** What the library holds of the open map now: its version, changed since or not, and its revision;
 *  null for a map it holds nothing of. */
export function currentLine(
  identity: StoredIdentity | null,
  words: EditorMessages['versions'],
): string | null {
  if (identity === null) return null;
  const version = mapVersion({ identity });
  const { revision } = identity;
  return version === undefined
    ? formatMessage(words.current.none, { revision })
    : formatMessage(words.current.named, { version: mapVersionText(version, words.changed), revision });
}

/** Why `label` names no version, said at the field; null for a label it takes once trimmed. */
export function labelProblem(label: string, words: EditorMessages['versions'], tag: string): string | null {
  const trimmed = label.trim();
  if (trimmed.length === 0) return words.name.empty;
  return trimmed.length > MAX_VERSION_LABEL_CHARS
    ? countText(words.name.long, MAX_VERSION_LABEL_CHARS, tag)
    : null;
}

/** Why a version's zip was not kept: the store had no room, or failed otherwise. */
const putCause = (put: Exclude<VersionPut, { readonly kind: 'made' }>, words: PanelWords): string =>
  put.kind === 'full' ? words.versions.failure.full : '';

/** How naming version `label` ended, in the author's words, and whether a version was kept. */
export function nameOutcomeText(
  outcome: NameOutcome,
  label: string,
  words: PanelWords,
  tag: string,
): { readonly text: string; readonly kept: boolean } {
  const own = words.versions;
  switch (outcome.kind) {
    case 'named':
      return { text: formatMessage(own.toast.named, { version: label.trim() }), kept: true };
    case 'badLabel':
      return { text: labelProblem(label, own, tag) ?? own.name.empty, kept: false };
    case 'notSaved':
      return {
        text: joinSentences(words.shell, [own.failure.notSaved, saveCause(outcome.failure, words.save)]),
        kept: false,
      };
    case 'notKept':
      return {
        text: joinSentences(words.shell, [own.failure.notKept, putCause(outcome.put, words)]),
        kept: false,
      };
  }
}

/** Why a restore went nowhere, led by the sentence that says nothing was restored. */
export function restoreFailureText(
  result: Exclude<RestoreResult, { readonly kind: 'restored' }>,
  words: PanelWords,
): string {
  const own = words.versions.failure;
  const cause = (): string => {
    if (result.kind === 'notSaved') return saveCause(result.failure, words.save);
    const { failure } = result;
    switch (failure.kind) {
      case 'removed':
        return own.removed;
      case 'missing':
        return own.missing;
      case 'changed':
        return own.changed;
      case 'newer':
        return formatMessage(own.newer, { format: failure.format });
      case 'notKept':
        return joinSentences(words.shell, [own.beforeNotKept, putCause(failure.put, words)]);
      case 'full':
        return saveCause(failure, words.save);
      case 'failed':
        return own.failed;
      case 'assets':
        return words.mapFile.refusal.assets;
      case 'zip':
      case 'unreadable':
      case 'language':
        return importFailureText(failure, words.mapFile);
    }
  };
  return joinSentences(words.shell, [words.versions.restore.failed, cause()]);
}

/** Why a version was not opened as a map of its own. */
export function asMapFailureText(
  result: Exclude<VersionAsMap, { readonly kind: 'stored' }>,
  words: PanelWords,
): string {
  const own = words.versions.failure;
  const cause =
    result.kind === 'missing'
      ? own.missing
      : result.kind === 'unstamped'
        ? own.noDataPack
        : importFailureText(result.failure, words.mapFile);
  return joinSentences(words.shell, [own.notOpened, cause]);
}
