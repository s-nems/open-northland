import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { ModelChange, NodeBox } from '@open-northland/editor/model';
import { START_SURROUNDINGS_HEXES } from '@open-northland/editor/players';
import { NO_TINT } from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { Tile } from '../../../view/picking.js';
import { patchStoredSettings, readStoredSettings } from '../../../view/settings/store.js';
import { vertexOfNode } from '../brush/path.js';
import type { AmountSource } from '../layers/amounts.js';
import {
  GROUND_WASH_PARTNER,
  HAND_FIXED_ROWS,
  HELD_SIGNPOST_ROWS,
  LEGEND_ROWS,
  type LegendSign,
  RINGED_WALK_ROWS,
  type ViewLayerId,
} from '../layers/catalogue.js';
import type { FlatColours } from '../layers/flat.js';
import { createViewLayers, flatColoursOf, type ViewLayers } from '../layers/index.js';
import { countFixedByHand } from '../layers/picks.js';
import type { NodeRange } from '../layers/range.js';
import { countRingedHexes } from '../layers/walk.js';
import type { HeldSignpost, SignpostSpot } from '../view/signposts.js';
import type { CellTint } from './hex-line.js';
import type { EditorShellDeps } from './index.js';
import { createViewBar, type ViewBar } from './view-bar/bar.js';

/** The rings the Gracze stage draws round its starts, which the legend explains while it is open. */
const START_RINGS: readonly LegendSign[] = ['startRing'];
/** And while a start is being placed, its ghost's ring and the gap round the other starts. */
const PLACING_RINGS: readonly LegendSign[] = ['startRing', 'ghostRing', 'gapRing'];
/** The layer the Gracze stage switches on, „Okolice startów”. */
const STARTS_LAYER: ViewLayerId = 'starts';
/** The layer that marks the map's chests on the minimap, „Skrzynie”. */
const CHESTS_LAYER: ViewLayerId = 'chests';
/** The layer of the game's signpost overlay, „Drogowskazy”. */
const SIGNPOSTS_LAYER: ViewLayerId = 'signposts';

export interface MapLayersDeps
  extends Pick<
    EditorShellDeps,
    | 'renderer'
    | 'terrain'
    | 'elevation'
    | 'patternColours'
    | 'world'
    | 'ownerColour'
    | 'scope'
    | 'tintTable'
    | 'signposts'
  > {
  readonly words: EditorMessages['shell'];
  /** The deposits' and shoals' amounts, which „Zasoby złóż” writes beside them. */
  readonly amounts: AmountSource;
  /** The status bar's place for the layers' toggles. */
  readonly bar: HTMLElement;
  readonly frame: HTMLElement;
  /** The map view, whose width folds the legend. */
  readonly view: HTMLElement;
  /** The see-through view's key as the player bound it in the game, as the keyboard prints it. */
  readonly seeThroughKey: string;
  /** The view bar's wheel toggle switched. */
  readonly onWheel: () => void;
  /** „Skrzynie” switched on or off. */
  readonly onChests: () => void;
}

/** The view's layers over the map, the view bar that switches them and the legend's rows of what the
 *  map holds and of what the open stage draws. */
export interface MapLayers {
  readonly layers: ViewLayers;
  readonly bar: ViewBar;
  /** The tint of the cell whose vertex lies nearest a node. */
  tintAt(node: Tile): CellTint;
  /** Whether „Skrzynie” is on, which marks the map's chests on the minimap. */
  showsChests(): boolean;
  /** A change of the map: the layers and the legend follow the lanes of the scope shown. */
  lanesChanged(change: ModelChange): void;
  /** The map's objects changed in `box`: the layers hear once a task. */
  objectsChanged(box: NodeBox): void;
  /** A signpost held in Obiekty, null once let go: the legend shows its rows while it is held. */
  holdSignpost(held: HeldSignpost | null): SignpostSpot | null;
  /** The Gracze stage opens, or is left: „Okolice startów” switches on with it, the ground layer on
   *  before coming back as it is left. */
  enterPlayers(entering: boolean): void;
  /** On the Gracze stage, the legend explains the rings of a start being placed, or no more. */
  placingStart(placing: boolean): void;
}

export function createMapLayers(deps: MapLayersDeps): MapLayers {
  const { terrain } = deps.scope;
  // The flat colours of the dictionary and the page colours they were last made from.
  let flatOf: { readonly patterns: number; readonly colours: number; readonly flat: FlatColours } | null =
    null;
  const flatColours = (): FlatColours => {
    const patterns = deps.terrain.ground?.patterns.length ?? 0;
    const colours = deps.patternColours?.length ?? 0;
    if (flatOf === null || flatOf.patterns !== patterns || flatOf.colours !== colours)
      flatOf = { patterns, colours, flat: flatColoursOf(deps.terrain, deps.patternColours) };
    return flatOf.flat;
  };
  let tintTable: readonly number[] | null = null;
  const layers = createViewLayers({
    renderer: deps.renderer,
    terrain: deps.terrain,
    elevation: deps.elevation,
    flatColours,
    hexes: () => deps.world().hexes,
    world: () => deps.world().snapshot,
    ownerColour: deps.ownerColour,
    amounts: deps.amounts,
    starts: () => deps.world().starts,
    tints: { lane: terrain.lanes.tints, table: () => tintTable },
    handFixed: terrain.lanes,
    roughness: terrain.lanes.roughness,
  });
  // „Barwy” follows the tints as a stroke paints them, once the game's table is read.
  void deps.tintTable.then((table) => {
    tintTable = table;
    layers.changed('tints');
  });
  // „Rodzaje podłoża”'s legend says whether a cell of the map is fixed by hand.
  const fixedCount = countFixedByHand(terrain.lanes, terrain.width);
  const showFixedLegend = (): void => bar.setLayerRows('flat', fixedCount.any() ? HAND_FIXED_ROWS : null);
  // „Chodzenie i budowa”'s legend says whether a hex of the map walks at a pace the map sets.
  const ringedCount = countRingedHexes(terrain.lanes.roughness, terrain.width * HALF_CELLS_PER_CELL);
  const showRingedLegend = (): void => bar.setLayerRows('walk', ringedCount.any() ? RINGED_WALK_ROWS : null);
  /** Whether a signpost is held, whose rows the legend then shows: the ones of „Drogowskazy” too while
   *  that layer is off. */
  let signpostHeld = false;
  const bar = createViewBar({
    words: deps.words,
    bar: deps.bar,
    frame: deps.frame,
    view: deps.view,
    heights: () => layers.heights,
    onLayer: (layer, on) => {
      layers.set(layer, on);
      if (layer === CHESTS_LAYER) deps.onChests();
      if (layer === SIGNPOSTS_LAYER) {
        deps.signposts.showAll(on);
        if (signpostHeld) showSignpostRows();
      }
    },
    seeThroughKey: deps.seeThroughKey,
    wheelSizes: readStoredSettings().editorWheelSizes,
    onWheel: (sizes) => {
      void patchStoredSettings({ editorWheelSizes: sizes });
      deps.onWheel();
    },
  });
  function showSignpostRows(): void {
    bar.setStageRows(
      signpostHeld
        ? [...(bar.isOn(SIGNPOSTS_LAYER) ? [] : LEGEND_ROWS.signposts), ...HELD_SIGNPOST_ROWS]
        : [],
    );
  }
  /** The ground layer on before the Gracze stage switched „Okolice startów” on, which leaving it gives
   *  back. */
  let groundBeforePlayers: ViewLayerId | undefined;
  /** The node box the map's objects changed in since the layers last heard, told them once a task. */
  let changedObjects: NodeRange | null = null;
  showFixedLegend();
  showRingedLegend();
  return {
    layers,
    bar,
    tintAt(node) {
      const shown = deps.scope.terrain;
      const at = vertexOfNode(node.col, node.row, shown.width, shown.height);
      const entry = shown.lanes.tints[at.row * shown.width + at.column] ?? NO_TINT;
      return { entry, colour: tintTable === null ? null : (tintTable[entry] ?? null) };
    },
    showsChests: () => bar.isOn(CHESTS_LAYER),
    lanesChanged(change) {
      if (change.subMap !== deps.scope.subMap) return;
      if (change.kind === 'nodes' && change.lane === 'roughness') {
        layers.changed('roughness');
        const before = ringedCount.any();
        ringedCount.changed(change.box);
        if (ringedCount.any() !== before) showRingedLegend();
      }
      if (change.kind !== 'cells') return;
      if (change.lane === 'tints') layers.changed('tints');
      if (change.lane !== 'picks' && change.lane !== 'shade') return;
      layers.changed('picks');
      const before = fixedCount.any();
      fixedCount.changed(change.box);
      if (fixedCount.any() !== before) showFixedLegend();
    },
    objectsChanged(box) {
      const told = changedObjects;
      changedObjects = {
        x0: Math.min(told?.x0 ?? box.minHx, box.minHx),
        x1: Math.max(told?.x1 ?? box.maxHx, box.maxHx),
        y0: Math.min(told?.y0 ?? box.minHy, box.minHy),
        y1: Math.max(told?.y1 ?? box.maxHy, box.maxHy),
      };
      if (told !== null) return;
      queueMicrotask(() => {
        const box = changedObjects;
        changedObjects = null;
        if (box !== null) layers.objectsChanged(box);
      });
    },
    holdSignpost(held) {
      if ((held !== null) !== signpostHeld) {
        signpostHeld = held !== null;
        showSignpostRows();
      }
      return deps.signposts.hold(held);
    },
    enterPlayers(entering) {
      layers.numberStarts(!entering);
      if (!entering) layers.startsReach(START_SURROUNDINGS_HEXES);
      bar.setStageRows(entering ? START_RINGS : []);
      if (entering) {
        const washes = [STARTS_LAYER, GROUND_WASH_PARTNER[STARTS_LAYER]];
        groundBeforePlayers = washes.find((layer) => layer !== undefined && bar.isOn(layer));
        bar.set(STARTS_LAYER, true);
        return;
      }
      bar.set(STARTS_LAYER, groundBeforePlayers === STARTS_LAYER);
      if (groundBeforePlayers !== undefined) bar.set(groundBeforePlayers, true);
    },
    placingStart: (placing) => bar.setStageRows(placing ? PLACING_RINGS : START_RINGS),
  };
}
