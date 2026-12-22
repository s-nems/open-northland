import { dismissBootProgress } from '@open-northland/client-shell/boot/progress';
import { replaceEntryUrl } from '@open-northland/client-shell/page/navigation-guard';
import type { SwapEntry } from '@open-northland/client-shell/runtime/entry-exit';
import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import { localizedMapText } from '@open-northland/content/map/strings';
import type { SubMapId } from '@open-northland/data';
import type { History, StepInfo } from '@open-northland/editor/history';
import type { CellShift, MapModel, MapScopeModel } from '@open-northland/editor/model';
import { bcp47Tag, currentLocale, formatMessage, mapTextLanguage } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import { tileToScreen } from '@open-northland/render';
import type { CameraController } from '@open-northland/world-view/camera/index';
import { withSubMap } from '../address.js';
import { type EditorMessages, loadEditorMessages } from '../i18n/index.js';
import { LANGUAGE_PARAM } from '../menu/settings.js';
import { type EditorNotice, showEditorNotice } from '../notice.js';
import { saveUnshown } from '../save/autosave.js';
import type { MapSaver } from '../save/saver.js';
import { shownMapText } from '../shell/map-text.js';
import type { ShellLanding, ShellNotice } from '../shell/navigation/landing.js';
import { unsavedLines } from '../shell/top/save-view.js';
import type { MapCentre } from './camera.js';
import { type Reopening, reopenView, scopeRequests } from './reopen.js';
import type { EditorSession } from './session.js';

/** What a view ends for: another scope `next`, which keeps this one for the way back; its own scope
 *  built anew in place; or for good. */
export type ViewEnd =
  | { readonly kind: 'scope'; readonly next: SubMapId | null }
  | { readonly kind: 'inPlace' }
  | { readonly kind: 'whole' };

export interface ViewRebuildsDeps {
  readonly words: EditorMessages;
  readonly swap: SwapEntry;
  /** The address's parameters the view was built with, which a view built anew reads too. */
  readonly params: URLSearchParams;
  /** The main map or the sub-map the view shows. */
  readonly subMap: SubMapId | null;
  readonly model: MapModel;
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly camera: Pick<CameraController, 'camera' | 'uncoveredView'>;
  readonly saver: Pick<MapSaver, 'stored' | 'failure' | 'unsaved' | 'save' | 'savedAt' | 'unsavedSteps'>;
  readonly session: Pick<EditorSession, 'show' | 'waitFor'> & {
    /** Ends the session no view shows any more. */
    end(): void;
  };
  /** Takes this view down for `end`, answering the canvas a new view draws on. */
  readonly teardown: (end: ViewEnd) => HTMLCanvasElement;
  /** Draws the view `opening` asks for on `canvas` in `words`; false when missing content halted the
   *  boot with the game's notice. */
  readonly show: (canvas: HTMLCanvasElement, opening: Reopening, words: EditorMessages) => Promise<boolean>;
}

/** The view built anew over the same session: for a terrain put in place, another scope, or the game's
 *  settings it takes only so. */
export interface ViewRebuilds {
  /**
   * Builds the view anew for the terrain now in place, its camera over the cells it showed. A build that
   * fails takes back the step that put the terrain there and builds the view of the map before it,
   * which says so; one that fails again leaves the notice with the way back to the menu.
   */
  terrainReplaced(moved: CellShift): void;
  /** The sub-map shown went: the main map shows, naming it, unless the step that took it says so. */
  scopeGone(): void;
  /**
   * Builds the view anew on the main map or sub-map `next`, its camera where the address says, on the
   * stage open now; `notice` is what it says as it opens. It waits for the task that asked to end, so
   * what the stages queued on that task's edit is drawn on this view first, and takes the last request
   * of that task. A build that fails builds this scope's view again over the cells it showed, which
   * says so; one that fails again leaves the way back to the menu.
   */
  showScope(next: SubMapId | null, notice: ShellNotice | null, landing?: ShellLanding | null): void;
  /**
   * Builds the view anew on the scope shown, its camera where it stood, for the game's settings it takes
   * only so: in the language they name now, with that language's words and the address's.
   */
  settingsChanged(landing: ShellLanding | null): Promise<void>;
  /** Stops following the map. */
  dispose(): void;
}

/** A canvas in place of `canvas`, whose WebGL context a failed build destroyed. */
function freshCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  return fresh;
}

/** The world point at the middle of the uncovered view, and its zoom. */
function centreOf(camera: Pick<CameraController, 'camera' | 'uncoveredView'>): MapCentre {
  const view = camera.uncoveredView();
  return {
    x: (view.minX + view.maxX) / 2,
    y: (view.minY + view.maxY) / 2,
    scale: camera.camera().scale ?? 1,
  };
}

/** `centre` moved on with the cells by `moved`. */
function movedCentre(centre: MapCentre, moved: CellShift): MapCentre {
  const shift = tileToScreen(moved.columns, moved.rows);
  return { ...centre, x: centre.x + shift.x, y: centre.y + shift.y };
}

export function followViewRebuilds(deps: ViewRebuildsDeps): ViewRebuilds {
  const { words, subMap, model, history, camera, saver, session } = deps;
  // The view as it stood when a terrain was put in place, before the step's own moves of the camera,
  // and the step an undo was taking back then (null for another step), which tells a failed build
  // which way puts the terrain back.
  let replacedAt: MapCentre | null = null;
  let undoing: StepInfo | null = null;
  // The view of another scope a request asks for, built after the task that asked.
  const requests = scopeRequests((asked: Reopening) => buildScope(asked.subMap, asked.notice, asked.landing));
  // The title of the sub-map shown as the map last listed it, which a notice names once it is gone.
  let shownTitle = subMapTitle();
  const stopHolding = model.listen((change) => {
    if (change.kind === 'document' && change.document === 'meta') shownTitle = subMapTitle() ?? shownTitle;
    if (change.kind !== 'terrain' || change.subMap !== subMap || replacedAt !== null) return;
    replacedAt = centreOf(camera);
    undoing = history.nextUndo;
  });

  /** What a view built anew is built with. */
  interface Rebuild {
    readonly words: EditorMessages;
    readonly canvas: HTMLCanvasElement;
    /** Takes back what asked for the view, once its build failed. */
    readonly takeBack: () => void;
  }
  /**
   * Builds the view `next` asks for, or the one before it at `before`, which says `failed`. With neither
   * built the notice says it in their place, the map saves what it may save itself, the notice adds what no
   * save stored, and the session ends.
   */
  function rebuild(
    next: Reopening,
    before: Pick<Reopening, 'subMap' | 'camera'>,
    failed: string,
    { words: built, canvas: first, takeBack }: Rebuild,
  ): void {
    let canvas = first;
    let notice: EditorNotice | null = null;
    const restored: Reopening = { ...before, notice: { text: failed, undo: false }, landing: null };
    const ended = reopenView(next, restored, {
      show: (reopening) => deps.show(canvas, reopening, built),
      takeBack() {
        // A view the failed build left half made hears none of it.
        session.show(null);
        takeBack();
        canvas = freshCanvas(canvas);
      },
      halt() {
        dismissBootProgress();
        notice = showEditorNotice(freshCanvas(canvas), built, deps.swap, [{ kind: 'note', text: failed }]);
      },
      warn: (message) => diag.warn('content', message),
    }).then(async (stands) => {
      if (stands) return;
      await saveUnshown(saver, readStoredSettings().editorAutosave);
      if (saver.unsaved) {
        const cause = saver.failure?.kind ?? null;
        diag.warn('content', 'the map closed with changes no save stored', { cause });
        const { save } = built.shell;
        notice?.say(
          [save.leave.title, ...unsavedLines(saver, save, bcp47Tag())].map((text) => ({
            kind: 'note',
            text,
          })),
        );
      }
      session.end();
    });
    session.waitFor(ended);
  }

  function buildScope(
    next: SubMapId | null,
    notice: ShellNotice | null,
    landing: ShellLanding | null,
    built: EditorMessages = words,
    view: MapCentre | null = null,
  ): void {
    const before = centreOf(camera);
    replaceEntryUrl(withSubMap(window.location.href, next));
    const canvas = deps.teardown(next !== subMap ? { kind: 'scope', next } : { kind: 'inPlace' });
    rebuild(
      { subMap: next, camera: view, notice, landing },
      { subMap, camera: before },
      built.subMaps.failed,
      {
        words: built,
        canvas,
        takeBack: () => replaceEntryUrl(withSubMap(window.location.href, subMap)),
      },
    );
  }

  /** The title the map lists the sub-map shown by, in the editor's language; undefined once it lists it
   *  no more, and for the main map. */
  function subMapTitle(): string | undefined {
    const entry = model.meta.subMaps.find((listed) => listed.id === subMap);
    const title =
      entry === undefined ? undefined : localizedMapText(entry.title, mapTextLanguage(currentLocale()));
    return title === undefined ? undefined : shownMapText(title);
  }

  return {
    terrainReplaced(moved) {
      const before = replacedAt ?? centreOf(camera);
      // An undo put the terrain there when the step it was taking back now waits to be redone.
      const back = undoing !== null && history.nextRedo === undoing ? 'redo' : 'undo';
      const canvas = deps.teardown({ kind: 'inPlace' });
      const { width, height } = deps.scope.terrain;
      const text = formatMessage(words.terrain.resize.rebuilt, { width, height });
      rebuild(
        {
          subMap,
          camera: movedCentre(before, moved),
          notice: { text, undo: back === 'undo' },
          landing: null,
        },
        { subMap, camera: before },
        words.terrain.resize.rebuildFailed,
        { words, canvas, takeBack: () => history[back]() },
      );
    },
    scopeGone() {
      requests.askUnlessAsked({
        subMap: null,
        camera: null,
        notice: {
          text: formatMessage(words.subMaps.gone, { title: shownTitle ?? subMap ?? '' }),
          undo: false,
        },
        landing: null,
      });
    },
    showScope(next, notice, landing = null) {
      requests.ask({ subMap: next, camera: null, notice, landing });
    },
    async settingsChanged(landing) {
      const words = await loadEditorMessages(currentLocale());
      // The content's own strings are read in the address's language.
      const language = new URLSearchParams(window.location.search).get(LANGUAGE_PARAM);
      if (language === null) deps.params.delete(LANGUAGE_PARAM);
      else deps.params.set(LANGUAGE_PARAM, language);
      const notice = { text: words.shell.menu.applied, undo: false };
      buildScope(subMap, notice, landing, words, centreOf(camera));
    },
    dispose: stopHolding,
  };
}
