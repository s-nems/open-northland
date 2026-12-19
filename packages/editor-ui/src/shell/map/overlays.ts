import type { StageId } from '@open-northland/editor/model';
import type { Viewport } from '@open-northland/render';
import { nodeBounds } from '@open-northland/world-view/picking';
import { type BrushOutline, createBrushOutline } from '../../brush/outline.js';
import type { CellGrid } from '../../layers/cells.js';
import { createMarksLayer, type MarksLayer } from '../../marks/layer.js';
import { createPlanTaskMarks, type PlanTaskMarks } from '../../marks/plan-tasks.js';
import { createStartMarks, type StartMarks } from '../../marks/starts.js';
import { createObjectGhost, type ObjectGhost } from '../../stages/objects/ghost.js';
import { createObjectMarks, type ObjectMarks } from '../../stages/objects/marks.js';
import { createRingSizes } from '../../stages/objects/ring-sizes.js';
import type { FlowPresence } from '../../stages/rules/flow/window.js';
import { type CellOutline, createCellOutline } from '../../stages/terrain/cell-outline.js';
import { createRegionOverlay, type RegionOverlay } from '../../stages/terrain/region/region-overlay.js';
import { createRoadMarks, type RoadMarks } from '../../stages/terrain/road-marks.js';
import { createWeatherOutline, type WeatherOutline } from '../../stages/terrain/weather-outline.js';
import type { EditorShellDeps } from '../index.js';
import { createPlaceMarker, type PlaceMarker } from './place-marker.js';
import type { ViewFit } from './view-fit.js';

export interface MapOverlaysDeps
  extends Pick<
    EditorShellDeps,
    'renderer' | 'camera' | 'terrain' | 'elevation' | 'model' | 'scope' | 'world' | 'objectBounds'
  > {
  readonly cells: CellGrid;
  readonly fit: Pick<ViewFit, 'worldOf' | 'covering'>;
}

/** What the stages draw over every sprite of the map, in that order, and the ring at a place the view
 *  moved to. */
export interface MapOverlays {
  /** The ring at a place the view moved to, from „Pokaż na mapie” or a step of Sprawdzenie. */
  readonly placeMarker: PlaceMarker;
  /** The rules' places and group members, shown on the Reguły stage alone. */
  readonly marks: MarksLayer;
  /** The places a computer plan names, shown on the Gracze stage while its plan is open. */
  readonly planMarks: MarksLayer;
  /** What the open plan's tasks do, shown on the Gracze stage while its plan is open. */
  readonly planTasks: PlanTaskMarks;
  /** What the plans of the seats „Plany komputera” picks do, shown on the Reguły stage, but the plan
   *  `planTasks` draws. */
  readonly rulePlanTasks: PlanTaskMarks;
  /** The movements the script orders, shown on the Reguły stage. */
  readonly scriptMoves: PlanTaskMarks;
  readonly brushOutline: BrushOutline;
  readonly weatherOutline: WeatherOutline;
  readonly cellOutline: CellOutline;
  readonly roadMarks: RoadMarks;
  readonly regionOverlay: RegionOverlay;
  /** The players' starts and the ghost of the one being placed, shown on the Gracze stage alone. */
  readonly startMarks: StartMarks;
  /** The chosen kind under the pointer on the Obiekty stage, and the eraser's marks and the ring of a
   *  found object. */
  readonly ghost: ObjectGhost;
  readonly objectMarks: ObjectMarks;
  /** The Obiekty stage's ghost and marks go over the view's layers too, which are drawn by now. */
  addOverLayers(): void;
  /** The rules' marks show on the Reguły stage, the plan's and the starts' on Gracze, and cost nothing
   *  otherwise; while „Przebieg” is open over either, the other's marks it ties to the map show too. */
  showFor(stage: StageId, flow: FlowPresence): void;
  /** After the view moved: `shown` is the world box the uncovered part of the screen shows, at `scale`. */
  frame(shown: Viewport, scale: number): void;
  /** After each drawn frame, with the uncovered part of the view. */
  everyFrame(view: Viewport): void;
  /** The ground's lanes changed and are drawn. */
  groundDrawn(): void;
  dispose(): void;
}

export function createMapOverlays(deps: MapOverlaysDeps): MapOverlays {
  const { renderer, cells, elevation, fit } = deps;
  const placeMarker = createPlaceMarker(deps.camera);
  // A plan's tasks lie under the places and names the stages mark.
  const planTasks = createPlanTaskMarks((hx, hy) => fit.worldOf(hx, hy));
  renderer.addViewMarks(planTasks.container);
  const rulePlanTasks = createPlanTaskMarks((hx, hy) => fit.worldOf(hx, hy));
  renderer.addViewMarks(rulePlanTasks.container);
  const scriptMoves = createPlanTaskMarks((hx, hy) => fit.worldOf(hx, hy));
  renderer.addViewMarks(scriptMoves.container);
  const marks = createMarksLayer(cells, elevation);
  renderer.addViewMarks(marks.container);
  const planMarks = createMarksLayer(cells, elevation);
  renderer.addViewMarks(planMarks.container);
  const brushOutline = createBrushOutline(cells);
  renderer.addViewMarks(brushOutline.container);
  const weatherOutline = createWeatherOutline(cells);
  renderer.addViewMarks(weatherOutline.container);
  const cellOutline = createCellOutline(cells);
  renderer.addViewMarks(cellOutline.container);
  const roadMarks = createRoadMarks(cells, elevation, deps.model, deps.scope, () => deps.world().hexes);
  renderer.addViewMarks(roadMarks.container);
  const regionOverlay = createRegionOverlay(cells);
  renderer.addViewMarks(regionOverlay.container);
  const startMarks = createStartMarks(
    (hx, hy) => fit.worldOf(hx, hy),
    () => fit.covering(),
  );
  renderer.addViewMarks(startMarks.container);
  const ghost = createObjectGhost(elevation);
  const objectMarks = createObjectMarks(
    elevation,
    nodeBounds(deps.terrain),
    createRingSizes({
      world: () => deps.world(),
      renderer,
      objectBounds: deps.objectBounds,
      nodeWidth: () => nodeBounds(deps.terrain).width,
    }),
  );
  return {
    placeMarker,
    marks,
    planMarks,
    planTasks,
    rulePlanTasks,
    scriptMoves,
    brushOutline,
    weatherOutline,
    cellOutline,
    roadMarks,
    regionOverlay,
    startMarks,
    ghost,
    objectMarks,
    addOverLayers() {
      renderer.addViewMarks(ghost.container);
      renderer.addViewMarks(objectMarks.container);
      renderer.addViewMarks(ghost.words);
    },
    showFor(stage, flow) {
      const rulesTied = stage === 'rules' || (stage === 'players' && flow.kind !== 'closed');
      const planTied = stage === 'players' || (stage === 'rules' && flow.kind === 'plan');
      marks.setShown(rulesTied);
      planMarks.setShown(planTied);
      planTasks.setShown(planTied);
      rulePlanTasks.setShown(rulesTied);
      scriptMoves.setShown(stage === 'rules');
      startMarks.setShown(stage === 'players');
    },
    frame(shown, scale) {
      marks.frame(shown, scale);
      planMarks.frame(shown, scale);
      planTasks.frame(shown, scale);
      rulePlanTasks.frame(shown, scale);
      scriptMoves.frame(shown, scale);
      ghost.frame(shown, scale);
      startMarks.frame(shown, scale);
      objectMarks.frame(shown, scale);
      brushOutline.setScale(scale);
      cellOutline.setScale(scale);
      weatherOutline.frame(shown, scale);
      regionOverlay.frame(shown, scale);
    },
    everyFrame: (view) => roadMarks.frame(view),
    groundDrawn() {
      brushOutline.groundDrawn();
      weatherOutline.groundDrawn();
      cellOutline.groundDrawn();
      regionOverlay.groundDrawn();
    },
    dispose() {
      placeMarker.dispose();
      ghost.dispose();
      objectMarks.dispose();
      brushOutline.dispose();
      weatherOutline.dispose();
      cellOutline.dispose();
      regionOverlay.dispose();
      roadMarks.dispose();
      marks.dispose();
      planMarks.dispose();
      planTasks.dispose();
      rulePlanTasks.dispose();
      scriptMoves.dispose();
      startMarks.dispose();
    },
  };
}
