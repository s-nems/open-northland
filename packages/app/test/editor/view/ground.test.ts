import { decodedTerrainOf, type EditorTerrain, type MapModel } from '@open-northland/editor/model';
import { groundTable, lowerTerrain, overlayValue } from '@open-northland/map-format';
import { type CellBox, terrainMapToScene } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { GROUND_VIEW, openGround } from '../../../../editor/test/support/ground.js';
import { createGroundScene, type DrawnGround } from '../../../src/editor/view/ground.js';

const GROUNDS = groundTable(GROUND_VIEW);
const WIDTH = 14;
const HEIGHT = 12;
const CELLS = WIDTH * HEIGHT;
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
/** `border` is void, which blackens the cells around it; the others are ground. */
const PATTERNS = ['border', 'meadow 01', 'mountain 01'];
const MEADOW = 1;
const MOUNTAIN = 2;
const VOID = 0;

/** A meadow framed by void, with a ridge of heights across it. */
function openMap(): { model: MapModel; terrain: EditorTerrain } {
  const ground = new Uint16Array(CELLS).fill(MEADOW);
  const elevation = new Uint8Array(CELLS);
  for (let row = 0; row < HEIGHT; row++) {
    for (let column = 0; column < WIDTH; column++) {
      const cell = row * WIDTH + column;
      if (row === 0 || column === 0 || row === HEIGHT - 1 || column === WIDTH - 1) ground[cell] = VOID;
      elevation[cell] = (column * 7 + row * 3) % 40;
    }
  }
  return openGround({
    width: WIDTH,
    height: HEIGHT,
    materials: ['meadow green'],
    patterns: PATTERNS,
    cells: new Uint16Array(CELLS),
    a: ground,
    b: ground,
    elevation,
  });
}

/** The scene lanes by name, so two dictionaries in another order compare. */
function named(scene: Pick<DrawnGround, 'ground' | 'transitions' | 'elevation' | 'brightness'>) {
  const pattern = (index: number) => scene.ground.patterns[index];
  const overlay = (value: number) =>
    value === 0 ? null : `${scene.transitions.types[Math.floor((value - 1) / 6)]}/${(value - 1) % 6}`;
  return {
    a: Array.from(scene.ground.a, pattern),
    b: Array.from(scene.ground.b, pattern),
    a1: Array.from(scene.transitions.a1, overlay),
    b1: Array.from(scene.transitions.b1, overlay),
    a2: Array.from(scene.transitions.a2, overlay),
    b2: Array.from(scene.transitions.b2, overlay),
    elevation: Array.from(scene.elevation),
    brightness: Array.from(scene.brightness),
  };
}

/** What a match's lowering of the terrain as it stands hands the renderer. */
function lowered(terrain: EditorTerrain) {
  const scene = terrainMapToScene(lowerTerrain(decodedTerrainOf(terrain), GROUNDS));
  return named(scene as DrawnGround);
}

describe('the scene lanes of the editor terrain', () => {
  it('are a full lowering of the terrain when the map opens', () => {
    const { terrain } = openMap();
    expect(named(createGroundScene(terrain, GROUNDS).drawn)).toEqual(lowered(terrain));
  });

  it('equal a full lowering of the edited map after each changed box is written', () => {
    const { model, terrain } = openMap();
    const ground = createGroundScene(terrain, GROUNDS);
    model.listen((change) => {
      if (change.kind === 'cells') ground.write(change.lane, change.box);
      else if (
        change.kind === 'names' &&
        change.dictionary !== 'objects' &&
        change.dictionary !== 'materials'
      )
        ground.renamed(change.dictionary);
    });
    const edit = model.editTerrain(null);
    // A hill, a void hole that blackens its neighbours, a shade picked by hand and an overlay.
    for (const [column, row, height] of [
      [5, 5, 200],
      [6, 5, 120],
      [5, 6, 90],
    ] as const)
      edit.set('elevation', row * WIDTH + column, height);
    edit.set('groundA', 3 * WIDTH + 9, VOID);
    edit.set('groundB', 8 * WIDTH + 4, MOUNTAIN);
    edit.set('shade', 2 * WIDTH + 2, 31);
    const record = edit.nameIndex('transitions', 'meadow 1');
    edit.set('transitionsB2', 4 * WIDTH + 4, overlayValue(record, 3));
    edit.flush();
    expect(named(ground.drawn)).toEqual(lowered(terrain));
    const change = edit.finish(STEP);
    change?.revert();
    expect(named(ground.drawn)).toEqual(lowered(terrain));
  });

  it('keeps a name the model lost and draws the name that took its index', () => {
    const { model, terrain } = openMap();
    const ground = createGroundScene(terrain, GROUNDS);
    model.listen((change) => {
      if (change.kind === 'cells') ground.write(change.lane, change.box);
      else if (change.kind === 'names' && change.dictionary === 'patterns') ground.renamed('patterns');
    });
    const cell = 5 * WIDTH + 5;
    const paint = (name: string) => {
      const edit = model.editTerrain(null);
      edit.set('groundA', cell, edit.nameIndex('patterns', name));
      return edit.finish(STEP);
    };
    paint('water shallow 00 00 00')?.revert();
    paint('plaster 00 00 00');
    expect(terrain.names.patterns).toEqual([...PATTERNS, 'plaster 00 00 00']);
    expect(ground.drawn.ground.patterns).toEqual([...PATTERNS, 'water shallow 00 00 00', 'plaster 00 00 00']);
    expect(named(ground.drawn)).toEqual(lowered(terrain));
  });

  it('draws each road node under the name of its kind, after an undo took a name back too', () => {
    const { model, terrain } = openMap();
    const ground = createGroundScene(terrain, GROUNDS);
    model.listen((change) => {
      if (change.kind === 'nodes' && change.lane === 'roadKind') ground.writeRoadKinds(change.box);
      else if (change.kind === 'names' && change.dictionary === 'roadKinds') ground.renamed('roadKinds');
    });
    const node = 6 * WIDTH * 2 + 7;
    const lay = (kind: string) => {
      const edit = model.editTerrain(null);
      edit.set('roads', node, 1);
      edit.set('roadKind', node, edit.nameIndex('roadKinds', kind));
      return edit.finish(STEP);
    };
    lay('overlay road sand')?.revert();
    lay('overlay road earth');
    const { names, kinds } = ground.drawn.roadKinds;
    expect(names[kinds[node] ?? 0]).toBe('overlay road earth');
    expect(names[kinds[node + 1] ?? 0]).toBeUndefined();
  });

  it('names the cells whose drawn lanes a change moved, and how the renderer redraws them', () => {
    const { terrain } = openMap();
    const ground = createGroundScene(terrain, GROUNDS);
    const box: CellBox = { minCol: 5, maxCol: 6, minRow: 5, maxRow: 5 };
    // A height shades the cells up to two rows above and two columns east of it.
    const shaded = { minCol: 5, maxCol: 8, minRow: 3, maxRow: 5 };
    /** The cells marked moved since the last look, the marks taken. */
    const moved = (): number[] => {
      const marked = [...ground.moved.keys()].filter((cell) => ground.moved[cell] === 1);
      ground.moved.fill(0);
      return marked;
    };
    expect(moved()).toEqual([]);
    expect(ground.write('elevation', box)).toEqual({ box: shaded, edit: 'height', lifted: shaded });
    expect(moved()).toHaveLength(4 * 3);
    // A triangle shades the cells beside it and the row below; a ground that shades alike moves no object.
    const reach = { minCol: 4, maxCol: 7, minRow: 5, maxRow: 6 };
    expect(ground.write('groundA', box)).toEqual({ box: reach, edit: 'ground', lifted: null });
    // Void blackens the cell it lies in and the two below that read it.
    terrain.lanes.groundA[5 * WIDTH + 5] = VOID;
    expect(ground.write('groundA', box)).toEqual({
      box: reach,
      edit: 'ground',
      lifted: { minCol: 5, maxCol: 6, minRow: 5, maxRow: 6 },
    });
    expect(moved()).toEqual([5 * WIDTH + 5, 6 * WIDTH + 5, 6 * WIDTH + 6]);
    expect(ground.write('transitionsA1', box)).toEqual({ box, edit: 'ground', lifted: null });
    expect(ground.write('shade', box)).toEqual({ box, edit: 'height', lifted: box });
    expect(ground.write('materials', box)).toBeNull();
    expect(ground.write('picks', box)).toBeNull();
    expect(ground.write('tints', box)).toBeNull();
  });
});
