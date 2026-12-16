import { mapVersionText } from '@open-northland/content/map/version-text';
import type { MapListedVersion } from '@open-northland/data';
import { sameVersionLabel, type VersionName } from '@open-northland/editor/io';
import { countText, formatMessage, formatNumber } from '@open-northland/i18n';
import {
  MAP_FORMAT_VERSION,
  MAX_VERSION_DESCRIPTION_CHARS,
  MAX_VERSION_LABEL_CHARS,
} from '@open-northland/map-format';
import type { MapVersionEntry, VersionKind } from '@open-northland/map-import/map-versions';
import { GAME_VERSION } from '@open-northland/platform/build-version';
import { type EditorMessages, joinSentences } from '../../i18n/editor/index.js';
import { importFailureText } from '../map-file/refusal.js';
import { saveCause } from '../shell/top/save-view.js';
import type { VersionPut } from './store.js';
import type { NameOutcome, RestoreResult, VersionAsMap, WorkingCopy } from './stored-map.js';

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
  /** The description given with a named version's label, line breaks kept; null on an automatic
   *  version, which holds the description of the version it is based on. */
  readonly description: string | null;
  /** On the named version the working copy equals or descends from: „teraz”, or „teraz, ze zmianami”
   *  once it moved on; null on every other row. */
  readonly now: string | null;
  /** When it was made, the named version an automatic one holds, the revision of a named one whose
   *  label another named version shares, the release that made it where that is not this build, its
   *  size, and its map format where that is not this build's. */
  readonly facts: string;
  /** What a question names it by: the label, or the reason with the date. */
  readonly called: string;
  /** Why it can be neither restored nor opened, for a version of a newer format; null otherwise. */
  readonly newer: string | null;
}

/** The versions of a map, named and automatic apart, the newest first in each. */
export interface VersionList {
  readonly named: readonly VersionRow[];
  readonly auto: readonly VersionRow[];
  /** What they take together; null without any. */
  readonly total: string | null;
}

/** The build a list is read in: its map format and release. */
export interface ListedBy {
  readonly format: number;
  readonly release: string;
}
const THIS_BUILD: ListedBy = { format: MAP_FORMAT_VERSION, release: GAME_VERSION };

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

/** The named version `working` equals or descends from among `entries`: the newest one of its label. */
function currentEntry(
  entries: readonly MapVersionEntry[],
  working: WorkingCopy | null,
): MapVersionEntry | undefined {
  const label = working?.version?.label;
  return label === undefined
    ? undefined
    : entries.find((entry) => entry.kind === 'manual' && entry.label === label);
}

/** The rows of `entries`, as listed newest first, with dates in `tag`'s language; the row `working`
 *  equals or descends from says so. */
export function versionList(
  entries: readonly MapVersionEntry[],
  words: EditorMessages['versions'],
  tag: string,
  working: WorkingCopy | null,
  build: ListedBy = THIS_BUILD,
): VersionList {
  const dated = new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeStyle: 'short' });
  const current = currentEntry(entries, working);
  const named = entries.filter((entry) => entry.kind === 'manual');
  const shared = (entry: MapVersionEntry): boolean =>
    entry.kind === 'manual' &&
    named.some((other) => other !== entry && sameVersionLabel(other.label, entry.label));
  const rows = entries.map((entry): VersionRow => {
    const date = dated.format(new Date(entry.madeAt));
    const title =
      entry.kind === 'auto'
        ? words.reason[entry.reason]
        : (entry.label ?? formatMessage(words.revision, { revision: entry.revision ?? 0 }));
    const facts = [
      date,
      ...(entry.kind === 'auto' && entry.label !== null
        ? [formatMessage(words.basedOn, { label: entry.label })]
        : []),
      ...(shared(entry) ? [formatMessage(words.revision, { revision: entry.revision ?? 0 })] : []),
      ...(entry.release === '' || entry.release === build.release
        ? []
        : [formatMessage(words.release, { release: entry.release })]),
      sizeText(entry.size, words),
      ...(entry.mapFormat === build.format ? [] : [formatMessage(words.format, { format: entry.mapFormat })]),
    ];
    return {
      name: entry.name,
      kind: entry.kind,
      title,
      description: entry.kind === 'manual' ? entry.description : null,
      now: entry !== current ? null : working?.version?.changed === true ? words.now.changed : words.now.same,
      facts: facts.join(' · '),
      called: entry.kind === 'auto' ? formatMessage(words.autoCalled, { reason: title, date }) : title,
      newer:
        entry.mapFormat > build.format ? formatMessage(words.newerTip, { format: entry.mapFormat }) : null,
    };
  });
  const bytes = entries.reduce((sum, entry) => sum + entry.size, 0);
  return {
    named: rows.filter((row) => row.kind === 'manual'),
    auto: rows.filter((row) => row.kind === 'auto'),
    total: entries.length === 0 ? null : formatMessage(words.total, { size: sizeText(bytes, words) }),
  };
}

/** What the working copy is now: its named version, changed since or not, or none yet. */
export function currentLine(version: MapListedVersion | null, words: EditorMessages['versions']): string {
  return version === null
    ? words.current.none
    : formatMessage(words.current.named, { version: mapVersionText(version, words.changed) });
}

/** What the top bar's versions button reads and says on hover: the working copy's version, or
 *  „Wersje” for a map no version was named of. */
export function versionsButtonText(
  version: MapListedVersion | null,
  words: EditorMessages['versions'],
): { readonly label: string; readonly tip: string } {
  if (version === null) return { label: words.open, tip: words.openTip };
  const shown = mapVersionText(version, words.changed);
  return { label: shown, tip: formatMessage(words.chipTip, { version: shown }) };
}

/** The automatic version the newest restore kept of the map as it was before, the way back from it;
 *  undefined for a map no restore kept one of. */
export function beforeRestoreVersion(entries: readonly MapVersionEntry[]): MapVersionEntry | undefined {
  return entries.find((entry) => entry.kind === 'auto' && entry.reason === 'beforeRestore');
}

/** What the editor says once version `name` of `entries` was restored; the version is named as a
 *  question names it, or by its file name where it is gone. */
export function restoredNotice(
  entries: readonly MapVersionEntry[],
  name: string,
  words: EditorMessages['versions'],
  tag: string,
): string {
  const { named, auto } = versionList(entries, words, tag, null);
  const row = [...named, ...auto].find((each) => each.name === name);
  return formatMessage(words.restored.notice, {
    version: row?.called ?? name,
    before: words.reason.beforeRestore,
  });
}

/** The label a room announces to its members: one line without control, format or bidi characters,
 *  as the network takes it (`parseRoomMapVersion`). The map format itself bounds only the length. */
const ONE_PRINTABLE_LINE = /^[^\p{C}\p{Zl}\p{Zp}]+$/u;

/** Why `name`, as `versionName` reads the fields, names no version, said at the form; null for a name
 *  it takes. */
export function nameProblem(
  name: VersionName,
  words: EditorMessages['versions'],
  tag: string,
): string | null {
  const { label, description = '' } = name;
  if (label.length === 0) return words.name.empty;
  if (label.length > MAX_VERSION_LABEL_CHARS) return countText(words.name.long, MAX_VERSION_LABEL_CHARS, tag);
  if (!ONE_PRINTABLE_LINE.test(label)) return words.name.notLine;
  return description.length > MAX_VERSION_DESCRIPTION_CHARS
    ? countText(words.description.long, MAX_VERSION_DESCRIPTION_CHARS, tag)
    : null;
}

/** The question before a save under `label` replaces `replaced`, the named versions of that label. */
export function replaceQuestion(
  label: string,
  replaced: readonly MapVersionEntry[],
  words: EditorMessages['versions'],
  tag: string,
): { readonly title: string; readonly lines: readonly string[] } {
  const own = words.replace;
  return {
    title: formatMessage(own.title, { version: label }),
    lines: [
      own.question,
      own.warning,
      ...(replaced.length > 1 ? [countText(own.all, replaced.length, tag)] : []),
    ],
  };
}

/** Why a version's zip was not kept: the store had no room, or failed otherwise. */
const putCause = (put: Exclude<VersionPut, { readonly kind: 'made' }>, words: PanelWords): string =>
  put.kind === 'full' ? words.versions.failure.full : '';

/** How saving version `name` ended, in the author's words, and whether a version was kept; `trash`
 *  where a replaced version went to the system's trash. */
export function nameOutcomeText(
  outcome: NameOutcome,
  name: VersionName,
  words: PanelWords,
  tag: string,
  trash: boolean,
): { readonly text: string; readonly kept: boolean } {
  const own = words.versions;
  const version = name.label;
  switch (outcome.kind) {
    case 'named':
      return { text: formatMessage(own.toast.named, { version }), kept: true };
    case 'replaced':
      return {
        text: formatMessage(trash ? own.toast.replacedTrash : own.toast.replaced, { version }),
        kept: true,
      };
    case 'oldKept':
      return { text: formatMessage(own.failure.oldKept, { version }), kept: true };
    case 'badName':
      return { text: nameProblem(name, own, tag) ?? own.name.empty, kept: false };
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
