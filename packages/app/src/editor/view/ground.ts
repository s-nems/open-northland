import { HALF_CELLS_PER_CELL, type NodeBox } from '@open-northland/data';
import {
  type CellLane,
  type EditorTerrain,
  NO_ROAD_KIND,
  NO_SHADE_EXCEPTION,
} from '@open-northland/editor/model';
import { shadeReachOfElevation, shadeReachOfGround } from '@open-northland/editor/terrain';
import {
  type GroundTable,
  NO_OVERLAY,
  overlayValue,
  shadeRule,
  transitionRef,
} from '@open-northland/map-format';
import type { CellBox, SceneTerrain, TerrainEdit } from '@open-northland/render';

/** A map's ground as the renderer draws it, every lane there. */
export type DrawnGround = Required<Omit<SceneTerrain, 'typeIds'>>;

/** The cells whose drawn lanes a change moved, and how the renderer redraws them. */
export interface GroundRedraw {
  readonly box: CellBox;
  readonly edit: TerrainEdit;
  /** The cells whose height or shade the change moved, which the objects standing there follow; null
   *  for none. */
  readonly lifted: CellBox | null;
}

/**
 * The scene lanes of the editor's terrain, which the renderer takes once and reads in place: the
 * ground patterns, the transition overlays, the heights and the brightness a match's lowering gives
 * the same terrain, and the road kinds. The scene's dictionaries only gain names, which the renderer
 * asks of them, while the model's lose the names an undo takes back; so a value of the model is written
 * under the scene's index of its name.
 */
export interface GroundScene {
  readonly drawn: DrawnGround;
  /** 1 for each cell, row-major, whose height or shade a write moved and which the landscape has not
   *  taken yet (`takeMovedCells`). */
  readonly moved: Uint8Array;
  /** Write `box` of a changed lane into the scene lanes; null for a lane the ground does not draw. */
  write(lane: CellLane, box: CellBox): GroundRedraw | null;
  /** Write the nodes of `box` of the changed road kind lane into the scene lane. */
  writeRoadKinds(box: NodeBox): void;
  /** The pattern, transition or road kind dictionary gained or lost names at its end. */
  renamed(dictionary: 'patterns' | 'transitions' | 'roadKinds'): void;
}

/** Which scene lane each of the model's transition lanes is drawn from. */
const TRANSITION_LANES = [
  ['transitionsA1', 'a1'],
  ['transitionsB1', 'b1'],
  ['transitionsA2', 'a2'],
  ['transitionsB2', 'b2'],
] as const;
const TRANSITION_LANE = new Map<CellLane, 'a1' | 'b1' | 'a2' | 'b2'>(TRANSITION_LANES);

/** A dictionary of the scene with the scene's index of each of the model's. */
interface SceneNames {
  readonly names: string[];
  readonly indexOf: Map<string, number>;
  /** The scene's index of each index of the model's dictionary. */
  ofModel: number[];
}

function sceneNames(model: readonly string[]): SceneNames {
  const names = [...model];
  return {
    names,
    indexOf: new Map(names.map((name, index) => [name, index])),
    ofModel: names.map((_name, index) => index),
  };
}

/** Take the model's dictionary as it now stands, each new name at the scene's end. */
function follow(scene: SceneNames, model: readonly string[]): void {
  scene.ofModel = model.map((name) => {
    const known = scene.indexOf.get(name);
    if (known !== undefined) return known;
    scene.indexOf.set(name, scene.names.length);
    scene.names.push(name);
    return scene.names.length - 1;
  });
}

export function createGroundScene(terrain: EditorTerrain, grounds: GroundTable): GroundScene {
  const { width, height, lanes, names } = terrain;
  const cells = width * height;
  const patterns = sceneNames(names.patterns);
  const records = sceneNames(names.transitions);
  const roadKindNames = sceneNames(names.roadKinds);
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  // The stone road keeps the model's value, which names no kind in the scene either.
  const roadKinds = {
    names: roadKindNames.names,
    kinds: new Uint16Array(lanes.roadKind.length).fill(NO_ROAD_KIND),
  };
  // Height and shade are bytes. An index lane is a u16 like the model's: the scene's dictionaries add
  // only the names the model's gain, which stay far below its range in a session.
  const indexLane = (): Uint16Array => new Uint16Array(cells);
  const ground = { patterns: patterns.names, a: indexLane(), b: indexLane() };
  const transitions = {
    types: records.names,
    a1: indexLane(),
    b1: indexLane(),
    a2: indexLane(),
    b2: indexLane(),
  };
  const elevation = new Uint8Array(cells);
  const brightness = new Uint8Array(cells);
  const moved = new Uint8Array(cells);
  const whole: CellBox = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };

  const ruleSource = {
    width,
    height,
    elevation: lanes.elevation,
    ground: { names: names.patterns, a: lanes.groundA, b: lanes.groundB },
  };
  // The rule reads the pattern dictionary as it stood when it was made.
  let shadeAt = shadeRule(ruleSource, grounds);

  /** Call `write` with every cell of `box` and its column and row. */
  const each = (box: CellBox, write: (cell: number, column: number, row: number) => void): void => {
    for (let row = box.minRow; row <= box.maxRow; row++) {
      for (let column = box.minCol; column <= box.maxCol; column++) write(row * width + column, column, row);
    }
  };
  /** Shade `box` again, marking the cells whose shade changed as moved; returns them, null for none. */
  const shade = (box: CellBox): CellBox | null => {
    let minCol = width;
    let maxCol = -1;
    let minRow = height;
    let maxRow = -1;
    each(box, (cell, column, row) => {
      const exception = lanes.shade[cell];
      const value = exception === NO_SHADE_EXCEPTION ? shadeAt(column, row) : (exception ?? 0);
      if (brightness[cell] === value) return;
      brightness[cell] = value;
      moved[cell] = 1;
      minCol = Math.min(minCol, column);
      maxCol = Math.max(maxCol, column);
      minRow = Math.min(minRow, row);
      maxRow = Math.max(maxRow, row);
    });
    return maxCol < 0 ? null : { minCol, maxCol, minRow, maxRow };
  };
  const copyPatterns = (from: Uint16Array, to: Uint16Array, box: CellBox): void =>
    each(box, (cell) => {
      to[cell] = patterns.ofModel[from[cell] ?? 0] ?? 0;
    });
  const copyOverlays = (from: Uint16Array, to: Uint16Array, box: CellBox): void =>
    each(box, (cell) => {
      const ref = transitionRef(from[cell] ?? NO_OVERLAY);
      to[cell] = ref === undefined ? NO_OVERLAY : overlayValue(records.ofModel[ref.record] ?? 0, ref.pair);
    });

  const copyRoadKinds = (box: NodeBox): void => {
    for (let hy = box.minHy; hy <= box.maxHy; hy++) {
      for (let hx = box.minHx; hx <= box.maxHx; hx++) {
        const node = hy * nodeWidth + hx;
        const kind = lanes.roadKind[node] ?? NO_ROAD_KIND;
        roadKinds.kinds[node] =
          kind === NO_ROAD_KIND ? NO_ROAD_KIND : (roadKindNames.ofModel[kind] ?? NO_ROAD_KIND);
      }
    }
  };

  const write = (changed: CellLane, box: CellBox): GroundRedraw | null => {
    switch (changed) {
      case 'groundA':
      case 'groundB': {
        copyPatterns(lanes[changed], changed === 'groundA' ? ground.a : ground.b, box);
        const reach = shadeReachOfGround(box, width, height);
        return { box: reach, edit: 'ground', lifted: shade(reach) };
      }
      case 'transitionsA1':
      case 'transitionsB1':
      case 'transitionsA2':
      case 'transitionsB2':
        copyOverlays(lanes[changed], transitions[TRANSITION_LANE.get(changed) ?? 'a1'], box);
        return { box, edit: 'ground', lifted: null };
      case 'elevation': {
        each(box, (cell) => {
          elevation[cell] = lanes.elevation[cell] ?? 0;
        });
        const reach = shadeReachOfElevation(box, width, height);
        shade(reach);
        // The ground's own hillshade follows the heights over the whole reach.
        each(reach, (cell) => {
          moved[cell] = 1;
        });
        return { box: reach, edit: 'height', lifted: reach };
      }
      case 'shade':
        shade(box);
        return { box, edit: 'height', lifted: box };
      case 'materials':
      case 'picks':
      case 'tints':
        return null;
    }
  };

  if (cells > 0) {
    copyPatterns(lanes.groundA, ground.a, whole);
    copyPatterns(lanes.groundB, ground.b, whole);
    for (const [from, to] of TRANSITION_LANES) copyOverlays(lanes[from], transitions[to], whole);
    each(whole, (cell) => {
      elevation[cell] = lanes.elevation[cell] ?? 0;
    });
    shade(whole);
    moved.fill(0);
    copyRoadKinds({ minHx: 0, maxHx: nodeWidth - 1, minHy: 0, maxHy: height * HALF_CELLS_PER_CELL - 1 });
  }

  return {
    drawn: { width, height, ground, transitions, elevation, brightness, roadKinds },
    moved,
    write,
    writeRoadKinds: copyRoadKinds,
    renamed(dictionary) {
      if (dictionary === 'transitions') {
        follow(records, names.transitions);
        return;
      }
      if (dictionary === 'roadKinds') {
        follow(roadKindNames, names.roadKinds);
        return;
      }
      follow(patterns, names.patterns);
      shadeAt = shadeRule(ruleSource, grounds);
    },
  };
}
