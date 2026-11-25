import { countProblems, type ProblemRow } from '@open-northland/editor/check';
import type { History, StepInfo } from '@open-northland/editor/history';
import { STAGES, type StageId } from '@open-northland/editor/model';
import {
  type Camera,
  cellColoursFromGround,
  type ElevationField,
  type SceneTerrain,
  type WorldRenderer,
} from '@open-northland/render';
import { findMapSource } from '../../../content/map-source/index.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { element, write } from '../../../hud/dom/parts/dom.js';
import { attachTipLayer } from '../../../hud/dom/parts/tip-layer.js';
import type { HudDomRoot } from '../../../hud/dom/root.js';
import { displayViewOf, uiScaleFor } from '../../../hud/ui-scale.js';
import { type EditorMessages, editorText } from '../../../i18n/editor/index.js';
import { bcp47Tag, currentLocale, formatMessage, mapTextLanguage } from '../../../i18n/index.js';
import type { CameraController } from '../../../view/camera/index.js';
import { readStoredSettings } from '../../../view/settings/store.js';
import { createTooltip } from '../../../view/tooltip.js';
import { createViewLayers, flatColoursOf } from '../layers/index.js';
import { createShellFrame } from './frame.js';
import { fillHelp, menuButton } from './help.js';
import { shellKeyOf } from './keys.js';
import { problemSummary, type StageMark, stageMark } from './marks.js';
import { createEditorMinimap } from './minimap.js';
import { createStagePanels } from './panels.js';
import { createPopover, type Popover } from './popover.js';
import type { CursorPosition } from './position.js';
import { createStageTabs } from './stage-tabs.js';
import { createStatusBar } from './status-bar.js';
import { createToasts } from './toast.js';
import { createTopBar } from './top-bar.js';
import { createTrail } from './trail.js';
import { createViewBar } from './view-bar.js';
import './shell.css';

export type { CursorPosition } from './position.js';

/** A map the editor opens from the game is past every stage's first steps. */
const STARTED: ReadonlySet<StageId> = new Set(STAGES);
/** No check runs on a map opened to look at, so it has no problem rows. */
const NO_PROBLEMS: readonly ProblemRow[] = [];
const OPENING_STAGE: StageId = 'terrain';

/** The minimap's colour per cell, from its ground patterns as the game's minimap takes it. */
function cellColoursOf(
  terrain: SceneTerrain,
  patternColours: readonly (number | undefined)[] | null,
): Uint32Array | null {
  const ground = terrain.ground;
  if (ground === undefined || patternColours === null) return null;
  return cellColoursFromGround(ground, terrain.width * terrain.height, (pattern) => patternColours[pattern]);
}

export interface EditorShellDeps {
  readonly root: HudDomRoot;
  readonly canvas: HTMLCanvasElement;
  readonly words: EditorMessages;
  readonly mapId: string;
  readonly renderer: WorldRenderer;
  readonly terrain: SceneTerrain;
  readonly elevation: ElevationField;
  /** The mean colour of each of the map's ground patterns, or null without ground lanes or pages. */
  readonly patternColours: readonly (number | undefined)[] | null;
  readonly camera: CameraController;
  readonly history: History;
  readonly onLeave: () => void;
}

/** The frame around the map view: stages, panels, bars, layers, minimap, help and the keys. */
export interface EditorShell {
  showPosition(position: CursorPosition): void;
  /** After each drawn frame: what follows the camera and the history. */
  afterFrame(): void;
  dispose(): void;
}

export function mountEditorShell(deps: EditorShellDeps): EditorShell {
  const { root, words, camera, history } = deps;
  const shell = words.shell;
  const lifetime = new AbortController();
  const plane = root.element;
  plane.classList.add('editor');
  const chip = createTooltip();
  const tips = attachTipLayer(plane, chip);
  const stageName = (stage: StageId): string => words[stage].name;

  const rows = NO_PROBLEMS;
  let stage: StageId = OPENING_STAGE;
  const markOf = (id: StageId): StageMark => stageMark(id, rows, STARTED.has(id));

  const tabs = createStageTabs(words, (next) => openStage(next));
  const top = createTopBar(shell, tabs.element);
  const panels = createStagePanels(words, () => frame.togglePane());
  const trail = createTrail(shell, stageName, (next) => openStage(next));
  const status = createStatusBar(
    shell,
    { width: deps.terrain.width, height: deps.terrain.height },
    trail.element,
    {
      undo: () => travel('undo'),
      redo: () => travel('redo'),
      openCheck: () => openStage('check'),
      zoom: (direction) => camera.zoomStep(direction),
    },
  );
  status.setSummary(problemSummary(countProblems(rows), shell.problems, bcp47Tag()));

  /** Set when the uncovered part of the view moved, which a symmetric move does without a camera move. */
  let viewMoved = true;
  const frame = createShellFrame(
    shell,
    { top: top.element, panel: panels.element, status: status.element },
    deps.canvas,
    (insets) => {
      camera.setViewInsets(insets);
      viewMoved = true;
    },
    (open) => panels.setPaneOpen(open),
  );
  plane.append(frame.element);

  const layers = createViewLayers({
    renderer: deps.renderer,
    terrain: deps.terrain,
    elevation: deps.elevation,
    flatColours: flatColoursOf(deps.terrain, deps.patternColours),
  });
  const viewBar = createViewBar(shell, (layer, on) => layers.set(layer, on));
  const minimap = createEditorMinimap({
    words: shell,
    terrain: deps.terrain,
    cellColours: cellColoursOf(deps.terrain, deps.patternColours),
    frame: readStoredSettings().minimapFrame,
    view: frame.view,
    onJump: (worldX, worldY) => camera.centreOn(worldX, worldY),
  });
  frame.view.append(viewBar.element, viewBar.legend, minimap.element);
  const toasts = createToasts(plane);

  const library = createPopover(frame.element, top.library, 'editor-library');
  const libraryNote = element('p', 'editor-note');
  write(libraryNote, shell.libraryNotBuilt);
  library.body.append(libraryNote, menuButton(deps.onLeave));
  const help = createPopover(frame.element, top.help, 'editor-help');
  fillHelp(help.body, shell, deps.onLeave);
  const popovers: readonly Popover[] = [library, help];
  top.library.addEventListener('click', () => toggle(library));
  top.help.addEventListener('click', () => toggle(help));
  const toggle = (popover: Popover): void => {
    for (const other of popovers) if (other !== popover) other.close();
    popover.toggle();
  };

  function openStage(next: StageId): void {
    for (const popover of popovers) popover.close();
    stage = next;
    frame.setStage(next);
    panels.show(next);
    tabs.update(next, markOf);
    trail.stageOpened(next);
  }

  /** Undo or redo one step; a step of another stage opens that stage and leaves the way back. */
  function travel(direction: 'undo' | 'redo'): void {
    const from = stage;
    const step: StepInfo | null = direction === 'undo' ? history.undo() : history.redo();
    if (step === null) return;
    const where = stageName(step.stage);
    if (step.stage !== from) {
      openStage(step.stage);
      trail.show(
        formatMessage(direction === 'undo' ? shell.trailUndone : shell.trailRedone, { stage: where }),
        from,
      );
    }
    toasts.show(
      formatMessage(direction === 'undo' ? shell.toastUndone : shell.toastRedone, {
        step: editorText(words, step.name),
        stage: where,
      }),
    );
  }

  window.addEventListener(
    'keydown',
    (event) => {
      const key = shellKeyOf(event);
      if (key === null) return;
      const open = popovers.find((popover) => popover.open);
      if (key === 'escape') {
        open?.close();
        return;
      }
      event.preventDefault();
      if (key === 'help') return toggle(help);
      if (open !== undefined) return;
      if (key === 'undo' || key === 'redo') travel(key);
      else if (key === 'flatView') viewBar.toggle('flat');
      else frame.togglePane();
    },
    { signal: lifetime.signal },
  );
  // The interface keeps the game HUD's scale for the window it is in.
  const rescale = (): void => {
    const view = displayViewOf(window.innerWidth, window.innerHeight);
    void root.setUiScale(uiScaleFor(view, readStoredSettings().uiScaleFactor));
  };
  window.addEventListener('resize', rescale, { signal: lifetime.signal });

  void findMapSource(deps.mapId).then((source) => {
    const name = localizedMapText(source?.entry.name, mapTextLanguage(currentLocale()));
    top.setMapName(name ?? deps.mapId);
  });
  top.setMapName(deps.mapId);
  openStage(OPENING_STAGE);

  let shownCamera: Camera | null = null;
  let shownUndo: StepInfo | null | undefined;
  let shownRedo: StepInfo | null | undefined;
  const stepName = (step: StepInfo | null): string | null =>
    step === null ? null : editorText(words, step.name);
  return {
    showPosition: status.showPosition,
    afterFrame() {
      tips.refresh();
      const view = camera.camera();
      if (view !== shownCamera || viewMoved) {
        shownCamera = view;
        viewMoved = false;
        const scale = view.scale ?? 1;
        const shown = camera.uncoveredView();
        layers.frame(shown, scale);
        minimap.showView(shown);
        status.setZoom(scale);
      }
      if (history.nextUndo !== shownUndo || history.nextRedo !== shownRedo) {
        shownUndo = history.nextUndo;
        shownRedo = history.nextRedo;
        status.setHistory(stepName(shownUndo), stepName(shownRedo));
      }
    },
    dispose() {
      lifetime.abort();
      for (const popover of popovers) popover.dispose();
      minimap.dispose();
      layers.dispose();
      status.dispose();
      toasts.dispose();
      frame.dispose();
      tips.dispose();
      chip.destroy();
    },
  };
}
