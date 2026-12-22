import { countText, formatMessage, formatNumber } from '@open-northland/i18n';
import { MAX_MAP_DOCUMENT_BYTES } from '@open-northland/map-format';
import type { EditorMessages } from '../../i18n/index.js';
import type { CopyOf } from '../../save/open.js';
import type { SaveFailure } from '../../save/protocol.js';
import type { MapSaver } from '../../save/saver.js';

type SaveWords = EditorMessages['shell']['save'];

/** What the save state shows: a copy the library does not hold yet, untouched or edited, or how the
 *  last save stands. */
export type SaveMark = 'copy' | 'copyChanged' | 'unsaved' | 'saving' | 'saved' | 'failed';

/** What the save popover offers, the first as its primary button. */
export type SaveAction = keyof SaveWords['action'];

/** The save state as the top bar and its popover show it. */
export interface SaveView {
  readonly mark: SaveMark;
  readonly label: string;
  readonly tip: string;
  /** The popover's lines, the first saying what the state means. */
  readonly lines: readonly string[];
  /** The technical text of a failure, shown on request; null for every other state. */
  readonly details: string | null;
  readonly actions: readonly SaveAction[];
}

/** What a refused save offers: another try where the store may take it, the map as it is open in a
 *  file and room made in „Moje mapy”, and a way out that writes over nothing where the stored map is
 *  another's or gone. */
const REFUSED_ACTIONS: Readonly<Record<SaveFailure['kind'], readonly SaveAction[]>> = {
  full: ['retry', 'exportFile', 'openLibrary'],
  failed: ['retry', 'exportFile', 'openLibrary'],
  changed: ['saveAsNew', 'openStored'],
  removed: ['saveAsNew'],
  binned: ['restoreAndSave', 'saveAsNew'],
  migrationNotKept: ['retry', 'exportFile', 'openLibrary'],
  // A file of the map would be as large: no import takes it back.
  tooLarge: ['retry'],
};

const BYTES_PER_MIB = 1024 * 1024;
/** The least size a cause names, so a small map never reads as needing nothing. */
const LEAST_MIB = 0.1;

/** Digits a size in MiB shows after the decimal point. */
const MIB_DIGITS = 1;

/** `bytes` in MiB as the reader's language writes a number, to one decimal place. */
export function mibText(bytes: number): string {
  return formatNumber(Math.max(LEAST_MIB, bytes / BYTES_PER_MIB), MIB_DIGITS);
}

/** The instant `at` in the author's own time: the hour of a save made today, with its date otherwise. */
function saveTime(at: string, tag: string, now: Date = new Date()): string {
  const saved = new Date(at);
  const today = saved.toDateString() === now.toDateString();
  return new Intl.DateTimeFormat(
    tag,
    today ? { timeStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' },
  ).format(saved);
}

/** Why a save was refused, in the author's words. */
export function saveCause(failure: SaveFailure, words: SaveWords): string {
  switch (failure.kind) {
    case 'full':
      return formatMessage(words.cause[failure.where], { needs: mibText(failure.needs) });
    case 'changed':
      return words.cause.changed;
    case 'removed':
      return words.cause.removed;
    case 'binned':
      return words.cause.binned;
    case 'migrationNotKept':
      return words.cause.migrationNotKept;
    case 'tooLarge':
      return formatMessage(words.cause.tooLarge, {
        size: mibText(failure.bytes),
        max: mibText(MAX_MAP_DOCUMENT_BYTES),
      });
    case 'failed':
      return words.cause.failed;
  }
}

/** How many changes no save stored, counted in steps of the history; null when it cannot tell, or
 *  when there are none. */
function unsavedStepsLine(steps: number | null, words: SaveWords, tag: string): string | null {
  return steps === null || steps === 0 ? null : countText(words.unsavedSteps, steps, tag);
}

/** What the library holds of a map left unsaved: when it was last saved and how many changes that lacks. */
export function unsavedLines(
  saver: Pick<MapSaver, 'savedAt' | 'unsavedSteps'>,
  words: SaveWords,
  tag: string,
): readonly string[] {
  const steps = unsavedStepsLine(saver.unsavedSteps, words, tag);
  return [
    ...(saver.savedAt === null
      ? []
      : [formatMessage(words.lastSave, { time: saveTime(saver.savedAt, tag) })]),
    ...(steps === null ? [] : [steps]),
  ];
}

/** The save state of `saver` as the author reads it, the copy notice telling what `copyOf` is. */
export function saveView(
  saver: Pick<MapSaver, 'status' | 'stored' | 'failure' | 'savedAt' | 'unsavedSteps'>,
  copyOf: CopyOf,
  words: SaveWords,
  tag: string,
  autosave = true,
  now: Date = new Date(),
): SaveView {
  const { status, failure } = saver;
  const time = saver.savedAt === null ? null : saveTime(saver.savedAt, tag, now);
  const lastSave = time === null ? [] : [formatMessage(words.lastSave, { time })];
  const mark: SaveMark =
    status === 'saving' || status === 'failed'
      ? status
      : saver.stored
        ? status
        : status === 'unsaved'
          ? 'copyChanged'
          : 'copy';
  const steps = saver.unsavedSteps;
  // A new map is told apart from a copy of another map until its first save.
  const fresh = copyOf === 'new';
  const unsavedState = fresh ? words.newMap.state : words.state;
  // An edited copy counts what nothing keeps yet.
  const label =
    mark === 'copyChanged' && steps !== null && steps > 0
      ? countText(fresh ? words.newMap.changes : words.copyChanges, steps, tag)
      : mark === 'copy' || mark === 'copyChanged'
        ? unsavedState[mark]
        : words.state[mark];
  const keeps = fresh ? words.newMap.tip : words.tipCopy;
  const tip =
    mark === 'copyChanged'
      ? `${label}. ${keeps}`
      : time === null
        ? label
        : formatMessage(words.tipSavedAt, { state: label, time });
  if (mark === 'failed' && failure !== null) {
    const steps = unsavedStepsLine(saver.unsavedSteps, words, tag);
    return {
      mark,
      label,
      tip,
      lines: [
        saveCause(failure, words),
        // The store holds another's version of a map saved elsewhere, and none of a removed one.
        ...(failure.kind === 'changed' || failure.kind === 'removed'
          ? []
          : [time === null ? words.notStoredYet : formatMessage(words.storedIntact, { time })]),
        ...(steps === null ? [] : [steps]),
        words.changesKept,
      ],
      details: failure.kind === 'failed' ? failure.message : null,
      actions: REFUSED_ACTIONS[failure.kind],
    };
  }
  const shown = { mark, label, tip, details: null };
  switch (mark) {
    case 'copy':
    case 'copyChanged': {
      const kept = mark === 'copyChanged' ? [keeps] : [];
      const about = autosave ? words.newMap.about : words.newMap.aboutManual;
      if (copyOf === 'new') return { ...shown, lines: [about, ...kept], actions: ['saveNew'] };
      const mission = copyOf === 'map' ? [] : [words.about[copyOf]];
      return { ...shown, lines: [words.about.copy, ...mission, ...kept], actions: ['saveCopy'] };
    }
    case 'unsaved':
      return { ...shown, lines: [words.about.unsaved, ...lastSave], actions: ['save'] };
    case 'saving':
      return { ...shown, lines: [words.about.saving], actions: [] };
    default:
      return { ...shown, lines: [words.about.saved, ...lastSave], actions: [] };
  }
}
