import {
  type GroundTable,
  NO_OVERLAY,
  overlayValue,
  shadeRule,
  transitionRef,
} from '@open-northland/data/map-format';
import { type CellLane, type EditorTerrain, NO_SHADE_EXCEPTION } from '@open-northland/editor/model';
import { shadeReachOfElevation, shadeReachOfGround } from '@open-northland/editor/terrain';
import type { CellBox, SceneTerrain, TerrainEdit } from '@open-northland/render';

/** A map's ground as the renderer draws it, every lane there. */
export type DrawnGround = Required<Omit<SceneTerrain, 'typeIds'>>;

/** The cells whose drawn lanes a change moved, and how the renderer redraws them. */
export interface GroundRedraw {
  readonly box: CellBox;
  readonly edit: TerrainEdit;
}

/**
 * The scene lanes of the editor's terrain, which the renderer takes once and reads in place: the
 * ground patterns, the transition overlays, the heights and the brightness a match's lowering gives
 * the same terrain. The scene's two dictionaries only gain names, which the renderer asks of them,
 * while the model's lose the names an undo takes back; so a value of the model is written under the
 * scene's index of its name.
 */
export interface GroundScene {
  readonly drawn: DrawnGround;
  /** Write `box` of a changed lane into the scene lanes; null for a lane the ground does not draw. */
  write(lane: CellLane, box: CellBox): GroundRedraw | null;
  /** The pattern or transition dictionary gained or lost names at its end. */
  renamed(dictionary: 'patterns' | 'transitions'): void;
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
  const lane = (): number[] => new Array<number>(cells).fill(0);
  const ground = { patterns: patterns.names, a: lane(), b: lane() };
  const transitions = { types: records.names, a1: lane(), b1: lane(), a2: lane(), b2: lane() };
  const elevation = lane();
  const brightness = lane();
  const whole: CellBox = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };

  const ruleSource = {
    width,
    height,
    elevation: lanes.elevation,
    ground: { patterns: names.patterns, a: lanes.groundA, b: lanes.groundB },
  };
  // The rule reads the pattern dictionary as it stood when it was made.
  let shadeAt = shadeRule(ruleSource, grounds);

  /** Call `write` with every cell of `box` and its column and row. */
  const each = (box: CellBox, write: (cell: number, column: number, row: number) => void): void => {
    for (let row = box.minRow; row <= box.maxRow; row++) {
      for (let column = box.minCol; column <= box.maxCol; column++) write(row * width + column, column, row);
    }
  };
  const shade = (box: CellBox): void =>
    each(box, (cell, column, row) => {
      const exception = lanes.shade[cell];
      brightness[cell] = exception === NO_SHADE_EXCEPTION ? shadeAt(column, row) : (exception ?? 0);
    });
  const copyPatterns = (from: Uint16Array, to: number[], box: CellBox): void =>
    each(box, (cell) => {
      to[cell] = patterns.ofModel[from[cell] ?? 0] ?? 0;
    });
  const copyOverlays = (from: Uint16Array, to: number[], box: CellBox): void =>
    each(box, (cell) => {
      const ref = transitionRef(from[cell] ?? NO_OVERLAY);
      to[cell] = ref === undefined ? NO_OVERLAY : overlayValue(records.ofModel[ref.record] ?? 0, ref.pair);
    });

  const write = (changed: CellLane, box: CellBox): GroundRedraw | null => {
    switch (changed) {
      case 'groundA':
      case 'groundB': {
        copyPatterns(lanes[changed], changed === 'groundA' ? ground.a : ground.b, box);
        const reach = shadeReachOfGround(box, width, height);
        shade(reach);
        return { box: reach, edit: 'ground' };
      }
      case 'transitionsA1':
      case 'transitionsB1':
      case 'transitionsA2':
      case 'transitionsB2':
        copyOverlays(lanes[changed], transitions[TRANSITION_LANE.get(changed) ?? 'a1'], box);
        return { box, edit: 'ground' };
      case 'elevation': {
        each(box, (cell) => {
          elevation[cell] = lanes.elevation[cell] ?? 0;
        });
        const reach = shadeReachOfElevation(box, width, height);
        shade(reach);
        return { box: reach, edit: 'height' };
      }
      case 'shade':
        shade(box);
        return { box, edit: 'height' };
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
  }

  return {
    drawn: { width, height, ground, transitions, elevation, brightness },
    write,
    renamed(dictionary) {
      if (dictionary === 'transitions') {
        follow(records, names.transitions);
        return;
      }
      follow(patterns, names.patterns);
      shadeAt = shadeRule(ruleSource, grounds);
    },
  };
}
