import type { CopyStamp } from '@open-northland/editor/io';
import { localizedMapText } from '../../../game/map/strings.js';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, currentLocale, formatMessage, mapTextLanguage } from '../../../i18n/index.js';
import {
  type AskingDialog,
  type DialogActions,
  type EditorDialogSpec,
  openEditorDialog,
} from '../../controls/dialog.js';
import { noteLine } from '../../controls/note.js';
import { createPopover, type Popover } from '../../controls/popover.js';
import { type AutosaveClock, createAutosave } from '../../save/autosave.js';
import type { CopyOf } from '../../save/open.js';
import { mayRetry } from '../../save/protocol.js';
import type { MapSaver, SaveOutcome } from '../../save/saver.js';
import { shownMapText } from '../map-text.js';
import {
  type SaveAction,
  type SaveMark,
  saveCause,
  saveTime,
  saveView,
  unsavedStepsLine,
} from './save-view.js';

/** Design px. */
const DIALOG_WIDTH = 520;

/** The glyph of each state: a tick once saved, a warning sign when refused, none while a dot shows. */
const MARK_GLYPH: Readonly<Record<SaveMark, string>> = {
  copy: '',
  copyChanged: GLYPH.warning,
  unsaved: '',
  saving: '',
  saved: GLYPH.check,
  failed: GLYPH.warning,
};

export interface SaveStateDeps {
  readonly words: EditorMessages['shell']['save'];
  /** The top bar's save control. */
  readonly control: HTMLButtonElement;
  readonly frame: HTMLElement;
  readonly saver: MapSaver;
  /** What the open map is a copy of, for the copy notice. */
  readonly copyOf: CopyOf;
  readonly toast: (text: string) => void;
  /** The interface scale, for a dialog's own plane. */
  readonly scale: () => number;
  /** Opens or closes a popover of the shell, which shows one at a time. */
  readonly toggle: (popover: Popover) => void;
  /** A new identity for the map saved as a new one; null where the build cannot make one. */
  readonly copyStamp: () => CopyStamp | null;
  /** Opens map `mapId` in the editor in place of this one. */
  readonly onOpen: (mapId: string) => void;
  /** Holds the editor still, its map and panels taking no input, or lets it go. */
  readonly hold: (held: boolean) => void;
  /** Opens „Moje mapy”, where the author can make room by removing maps. */
  readonly openLibrary: () => void;
  /** Writes the map as it is open now to a file, which always works. */
  readonly exportFile: () => void;
  /** Calls `listener` after each change of the map; the answer stops it. */
  readonly changes: (listener: () => void) => () => void;
  /** Whether an edit is under way, which no autosave interrupts. */
  readonly busy: () => boolean;
  readonly clock: AutosaveClock;
  /** The author's „Autozapis” as the map opens, and where its change is kept. */
  readonly autosaveOn: boolean;
  readonly keepAutosave: (on: boolean) => void;
  /** „Wersje”: the versions panel of a map the library holds, under the popover. */
  readonly versions: { readonly label: string; readonly tip: string; readonly open: () => void };
}

/** The top bar's save state: what the library holds of the open map, the save itself,
 *  and the question before the author leaves a map that is not saved. */
export interface SaveState {
  readonly popover: Popover;
  /** Ctrl+S: saves, or first shows what the save will do where that is not a plain save. */
  shortcut(): void;
  /** Runs `leave`, after asking when the map holds changes no save stored. */
  leaveAfterAsking(leave: () => void): void;
  /** Saves what no save stored and then runs `play` with the map's id, since „Zagraj” plays the stored
   *  map; a refused write asks first and starts nothing until a save goes through. */
  saveToPlay(play: (mapId: string) => void): void;
  dispose(): void;
}

export function createSaveState(deps: SaveStateDeps): SaveState {
  const { words, control, saver } = deps;
  const tag = bcp47Tag();
  control.setAttribute('aria-label', words.label);
  const mark = element('span', 'editor-save__mark');
  const label = element('span', 'editor-save__label');
  control.append(mark, label);
  const popover = createPopover(deps.frame, control, 'editor-savestate', words.label);
  control.addEventListener('click', () => deps.toggle(popover));

  /** The outcomes already told: saves asked for while one runs share its outcome and one toast. */
  const told = new WeakSet<SaveOutcome>();
  /** Whether the last save that ended was refused, which a save on its own says only once. */
  let refused = false;
  const finish = (outcome: SaveOutcome, wasStored: boolean): boolean => {
    if (told.has(outcome)) return outcome.saved;
    told.add(outcome);
    refused = !outcome.saved;
    if (!outcome.saved) deps.toast(words.toast.failed);
    else if (outcome.sessionVersionLost === true) deps.toast(words.toast.sessionVersionLost);
    else if (wasStored) deps.toast(words.toast.saved);
    else {
      // The name the game's lists show the new map under, in the reader's language.
      const name = localizedMapText(outcome.title, mapTextLanguage(currentLocale())) ?? outcome.mapId;
      const said = autosaveOn ? words.toast.savedCopy : words.toast.savedCopyManual;
      deps.toast(formatMessage(said, { name: shownMapText(name) }));
    }
    return outcome.saved;
  };
  /** A save the editor made on its own: a refusal is told once until a save succeeds, which says so,
   *  and a session version it could not keep before writing is told always. */
  const finishQuietly = (outcome: SaveOutcome): void => {
    if (told.has(outcome)) return;
    told.add(outcome);
    if (outcome.saved && outcome.sessionVersionLost === true) deps.toast(words.toast.sessionVersionLost);
    else if (outcome.saved === refused) deps.toast(outcome.saved ? words.toast.saved : words.toast.failed);
    refused = !outcome.saved;
  };
  let autosaveOn = deps.autosaveOn;
  const autosave = createAutosave({
    saver,
    changes: deps.changes,
    busy: deps.busy,
    clock: deps.clock,
    on: autosaveOn,
    ended: finishQuietly,
  });
  const autosaveRow = element('label', 'editor-savestate__auto');
  const autosaveBox = element('input', '');
  autosaveBox.type = 'checkbox';
  autosaveBox.checked = autosaveOn;
  const autosaveText = element('span', '');
  write(autosaveText, words.autosave);
  autosaveRow.append(autosaveBox, autosaveText);
  setTip(autosaveRow, words.autosaveTip);
  autosaveBox.addEventListener('change', () => {
    autosaveOn = autosaveBox.checked;
    autosave.turn(autosaveOn);
    deps.keepAutosave(autosaveOn);
    show();
  });
  // Versions live beside the save they are kept from; a copy no save stored yet has none.
  const versionsButton = button('on-button editor-savestate__versions');
  write(versionsButton, deps.versions.label);
  setTip(versionsButton, deps.versions.tip);
  versionsButton.addEventListener('click', () => {
    popover.close();
    deps.versions.open();
  });
  /** The part of the popover that follows the saver; „Autozapis” under it stays put, keeping its focus. */
  const stateBox = element('div', 'editor-savestate__state');
  popover.body.append(stateBox, autosaveRow, versionsButton);
  // A hidden page may be discarded or closed without a question: what is unsaved saves first.
  const hidden = (): void => {
    if (document.visibilityState === 'hidden') void autosave.now();
  };
  document.addEventListener('visibilitychange', hidden);
  const save = async (): Promise<boolean> => {
    const wasStored = saver.stored;
    return finish(await saver.save(), wasStored);
  };
  /** Takes the map out of the bin somebody moved it into, with the edits made since. */
  const restoreAndSave = async (): Promise<boolean> => finish(await saver.restoreAndSave(), true);
  /** Whether a copy saves now, which holds the editor until the copy opens. */
  let copying = false;
  /** Saves the map as a new one and goes on to `then` with it, where the stored map may not be
   *  written. The editor is held from the copy's read of the map to `then`, so no edit falls between
   *  them; a refused copy lets it go and shows why. */
  const saveAsNew = async (then: (mapId: string) => void): Promise<void> => {
    if (copying) return;
    const stamp = deps.copyStamp();
    if (stamp === null) {
      deps.toast(words.noDataPack);
      return;
    }
    copying = true;
    deps.hold(true);
    show();
    const outcome = await saver.saveCopy(stamp);
    if (finish(outcome, false) && outcome.saved) {
      then(outcome.mapId);
      return;
    }
    copying = false;
    deps.hold(false);
    show();
    if (!popover.open) deps.toggle(popover);
  };
  /** The questions open now, which the editor's teardown closes with it. */
  const asking = new Set<AskingDialog>();
  const ask = (
    spec: Omit<EditorDialogSpec, 'closed'> & { readonly actions: DialogActions },
  ): AskingDialog => {
    const dialog = openEditorDialog({ ...spec, closed: () => asking.delete(dialog) });
    asking.add(dialog);
    return dialog;
  };
  const askToOpenStored = (): void => {
    const dialog = ask({
      title: words.openStored.title,
      width: DIALOG_WIDTH,
      scale: deps.scale(),
      actions: {
        cancel: words.openStored.cancel,
        primary: { label: words.action.openStored, run: () => deps.onOpen(saver.mapId) },
        startOn: 'cancel',
      },
    });
    dialog.body.append(noteLine(words.openStored.body));
  };
  const run: Readonly<Record<SaveAction, () => void>> = {
    save: () => void save(),
    saveCopy: () => void save(),
    saveNew: () => void save(),
    retry: () => void save(),
    saveAsNew: () => void saveAsNew(deps.onOpen),
    openStored: askToOpenStored,
    openLibrary: () => deps.openLibrary(),
    restoreAndSave: () => void restoreAndSave(),
    exportFile: () => deps.exportFile(),
  };

  const show = (): void => {
    const view = saveView(saver, deps.copyOf, words, tag, autosaveOn);
    setHidden(versionsButton, !saver.stored);
    control.dataset.state = view.mark;
    mark.innerHTML = MARK_GLYPH[view.mark];
    write(label, copying ? words.state.savingCopy : view.label);
    setTip(control, copying ? words.state.savingCopy : view.tip);
    const [first, ...rest] = view.lines;
    const lead = noteLine(first ?? '');
    lead.classList.add('editor-savestate__lead');
    const actions = element('div', 'editor-savestate__actions');
    view.actions.forEach((action, at) => {
      const press = button(at === 0 ? 'on-button on-button--primary' : 'on-button');
      write(press, words.action[action]);
      press.addEventListener('click', run[action]);
      actions.append(press);
    });
    if (view.actions.some((action) => action === 'save' || action === 'saveCopy' || action === 'saveNew')) {
      const key = element('kbd', 'on-key');
      write(key, words.saveKey);
      actions.append(key);
    }
    stateBox.replaceChildren(
      lead,
      ...(view.details === null ? [] : [disclosure(words.details, view.details)]),
      ...rest.map((text) => noteLine(text)),
      ...(view.actions.length > 0 ? [actions] : []),
    );
  };
  const stop = saver.listen(show);
  show();

  /** „Mapa nie jest zapisana”: what leaving or playing would lose, and the ways on. „Zagraj” plays the
   *  stored map, so it offers no way on without a save. */
  const askBeforeLeaving = (go: (mapId: string) => void, playing: boolean): void => {
    const { failure } = saver;
    // A save that ended with changes left unsaved asks again rather than leave them behind.
    const again = (): void => (playing ? saveToPlay(go) : leaveAfterAsking(() => go(saver.mapId)));
    const saveAndGo = (): void => void save().then((saved) => saved && again());
    const leave = words.leave;
    const dialog = ask({
      title: words.leave.title,
      ...(failure === null ? {} : { subtitle: saveCause(failure, words) }),
      width: DIALOG_WIDTH,
      scale: deps.scale(),
      actions: {
        cancel: leave.stay,
        // „Zapisz do pliku” always works; leaving without a save is no way into a match.
        choices: [
          ...(playing ? [] : [{ label: leave.discard, run: () => handOver(go) }]),
          { label: words.action.exportFile, run: deps.exportFile },
        ],
        // A map stored as another's or gone goes on only by a save under a new identity, and one in the
        // bin by taking it out with the edits.
        primary: !mayRetry(failure)
          ? {
              label: playing ? leave.saveAsNewAndPlay : leave.saveAsNewAndLeave,
              run: () => void saveAsNew(go),
            }
          : failure?.kind === 'binned'
            ? {
                label: words.action.restoreAndSave,
                run: () => void restoreAndSave().then((saved) => saved && again()),
              }
            : {
                label:
                  failure !== null ? words.action.retry : playing ? leave.saveAndPlay : leave.saveAndLeave,
                run: saveAndGo,
              },
        startOn: 'cancel',
      },
    });
    const time = saver.savedAt === null ? null : saveTime(saver.savedAt, tag);
    const steps = unsavedStepsLine(saver.unsavedSteps, words, tag);
    dialog.body.append(
      ...(saver.stored ? [] : [noteLine(deps.copyOf === 'new' ? words.newMap.leave : leave.copy)]),
      noteLine(playing ? leave.playing : leave.lose),
      ...(time === null ? [] : [noteLine(formatMessage(words.lastSave, { time }))]),
      ...(steps === null ? [] : [noteLine(steps)]),
    );
  };
  /** Saves what no save stored and then goes on with the map's id; a save that leaves changes unsaved
   *  asks. The editor is held from the save to the page's handover, so no edit falls between them and
   *  nothing of the editor answers once it is going; a question lets it go. */
  const saveThenGo = (go: (mapId: string) => void, playing: boolean): void => {
    deps.hold(true);
    void saver.save().then((outcome) => {
      finishQuietly(outcome);
      if (outcome.saved && !saver.unsaved) {
        go(saver.mapId);
        return;
      }
      deps.hold(false);
      askBeforeLeaving(go, playing);
    });
  };
  /** Goes on at once, the editor held until the handover tears it down. */
  const handOver = (go: (mapId: string) => void): void => {
    deps.hold(true);
    go(saver.mapId);
  };
  const leaveAfterAsking = (leave: () => void): void => {
    if (!saver.unsaved && saver.status !== 'saving') {
      handOver(leave);
      return;
    }
    // A map the library holds saves itself on the way out while „Autozapis” is on; a refused save, a
    // copy no save stored yet and typing a field has not committed, which no save holds, ask.
    if (!autosaveOn || !saver.stored || !mayRetry(saver.failure) || saver.typing) {
      askBeforeLeaving(leave, false);
      return;
    }
    saveThenGo(leave, false);
  };
  // The author asked „Zagraj” to save, a copy's first save included, so only a refused write asks.
  const saveToPlay = (play: (mapId: string) => void): void => {
    if (saver.failure !== null) askBeforeLeaving(play, true);
    else if (saver.stored && !saver.unsaved && saver.status !== 'saving') handOver(play);
    else saveThenGo(play, true);
  };

  return {
    popover,
    shortcut() {
      // A refused save says why before it is tried again; every other save runs at once, a copy's
      // first one included, whose toast says under which name the library took it.
      if (saver.status !== 'failed' || popover.open) void save();
      else deps.toggle(popover);
    },
    leaveAfterAsking,
    saveToPlay,
    dispose() {
      for (const dialog of asking) dialog.close();
      document.removeEventListener('visibilitychange', hidden);
      autosave.dispose();
      stop();
      popover.dispose();
    },
  };
}

/** `text` behind a summary line that shows it on request. */
function disclosure(summary: string, text: string): HTMLElement {
  const box = element('details', 'editor-savestate__details');
  const line = element('summary', 'editor-savestate__summary');
  write(line, summary);
  box.append(line, noteLine(text));
  return box;
}
