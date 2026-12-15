import { createHistory } from '@open-northland/editor/history';
import { type MapModel, movedTerrain, resizeFrame, scopeOf } from '@open-northland/editor/model';
import { shadeReachOfElevation } from '@open-northland/editor/terrain';
import { type ActionLine, groundTable, type Rule, tintColour } from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { SUB_MAP } from '../../../../editor/test/fixtures/map.js';
import { GROUND_VIEW, openGround, uniformGround } from '../../../../editor/test/support/ground.js';
import { bindModelToView, REDRAW_BAND_CELLS, settlingHistory } from '../../../src/editor/view/bridge.js';
import { createGroundScene } from '../../../src/editor/view/ground.js';
import type { GroundColours } from '../../../src/editor/view/ground-colours.js';
import { worldDocumentsOf } from '../../../src/editor/view/world/documents.js';

const WIDTH = 20;
const HEIGHT = 16;
/** A tint colour, painted on cells and on an object. */
const DUSK = 0x675e57;
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;

/** A bridge over a flat meadow whose renderer, landscape, colours and world tell what they were asked;
 *  `beforeBinding` edits the map after the documents a world was built from were read (`read`). */
function bridged(beforeBinding: (model: MapModel) => void = () => undefined, width = WIDTH, height = HEIGHT) {
  const { model, terrain } = openGround(uniformGround(width, height, 'meadow green', 'meadow 01'));
  const read = worldDocumentsOf(model, null);
  beforeBinding(model);
  const told: string[] = [];
  /** How much had been told each time the bridge said the world lags. */
  const lags: number[] = [];
  /** Whether the newest world asked for left out its script. */
  let behind = false;
  let whileColoursSettle = (): void | Promise<void> => undefined;
  const box = ({ minCol, maxCol, minRow, maxRow }: CellBox) => `${minCol}..${maxCol} x ${minRow}..${maxRow}`;
  const colours: GroundColours = {
    patterns: [],
    cells: new Uint32Array(0),
    changed: (changed) => told.push(`colours ${box(changed)}`),
    settle: async () => {
      told.push('colours settled');
      await whileColoursSettle();
      return null;
    },
  };
  const bridge = bindModelToView({
    model,
    subMap: null,
    renderer: {
      updateTerrainRegion: (region, edit) => told.push(`redraw ${edit} ${box(region)}`),
      finishTerrainEdit: () => told.push('finish'),
      updateRoadKinds: (nodes) => told.push(`road kinds ${nodes.minHx},${nodes.minHy}`),
    },
    ground: createGroundScene(terrain, groundTable(GROUND_VIEW)),
    landscape: {
      objectsChanged: ({ minHx, maxHx, minHy, maxHy }) =>
        told.push(`objects ${minHx}..${maxHx} x ${minHy}..${maxHy}`),
      groundChanged: (moved) => told.push(`moved ${box(moved)}`),
      settled: () => Promise.resolve(),
    },
    waves: {
      groundChanged: (lifted) => told.push(`waves ${box(lifted)}`),
      objectsChanged: ({ minHx, maxHx, minHy, maxHy }) =>
        told.push(`wave objects ${minHx}..${maxHx} x ${minHy}..${maxHy}`),
    },
    colours,
    world: { request: () => told.push('world'), idle: () => Promise.resolve(), behind: () => behind },
    nextFrame: (step) => {
      told.push('frame');
      setTimeout(step);
    },
    drawn: {
      tintsChanged: (tinted) => told.push(`tints ${box(tinted)}`),
      heightsChanged: () => told.push('heights'),
      unitsChanged: () => told.push('units'),
      roadsChanged: ({ minHx, maxHx, minHy, maxHy }) =>
        told.push(`roads ${minHx}..${maxHx} x ${minHy}..${maxHy}`),
      wallsChanged: () => {},
    },
    onWorldStale: () => lags.push(told.length),
    onGroundDrawn: (drawn) => told.push(`drawn ${box(drawn)}`),
    onGroundSettled: (settled) => told.push(`settled ${box(settled)}`),
    onTerrainReplaced: ({ columns, rows }) => told.push(`replaced ${columns} ${rows}`),
    onScopeGone: () => undefined,
  });
  return {
    model,
    bridge,
    read,
    told,
    lags,
    /** Run `action` while the ground's colours are being settled, which waits for what it returns. */
    duringColours(action: () => void | Promise<void>): void {
      whileColoursSettle = action;
    },
    leaveScriptOut(): void {
      behind = true;
    },
  };
}

const UNIT = { id: 'u1', kind: 'person', hx: 2, hy: 2, seat: 0, profession: 'carrier' } as const;

/** The script of `model` with a rule added to its first folder, holding `actions`. */
function withRule(model: MapModel, actions: ActionLine[]) {
  const script = model.main.script;
  const [first, ...rest] = script.folders;
  if (first === undefined) throw new Error('a script holds a folder');
  const rule: Rule = { id: 'r1', active: true, require: 'all', conditions: [], actions };
  return { ...script, folders: [{ ...first, rules: [...first.rules, rule] }, ...rest] };
}

/** One flush of a terrain edit that raises a cell and paints another, far apart. */
function raiseAndPaint(model: MapModel) {
  const edit = model.editTerrain(null);
  edit.set('elevation', 4 * WIDTH + 4, 50);
  edit.set('groundA', 10 * WIDTH + 12, edit.nameIndex('patterns', 'mountain 01'));
  return edit.finish(STEP);
}

describe('the bridge from the map model to the view', () => {
  it('draws what one task changed as one region, then the objects on it, before the next task', async () => {
    const { model, told } = bridged();
    raiseAndPaint(model);
    expect(told).toEqual(['colours 12..12 x 10..10']);
    await Promise.resolve();
    // The height's shade reach and the triangle's, joined; a ground edit redraws the heights too. Only the
    // height moves objects: the mountain shades as the meadow did.
    expect(told.slice(1)).toEqual([
      'redraw ground 4..13 x 2..11',
      'drawn 4..13 x 2..11',
      'moved 4..6 x 2..4',
    ]);
  });

  it('draws a region of more cells than a band in bands of whole rows a frame apart, then settles', async () => {
    const width = 64;
    const rows = REDRAW_BAND_CELLS / width;
    const height = 2 * rows + 1;
    const { model, bridge, told } = bridged(() => undefined, width, height);
    const edit = model.editTerrain(null);
    for (let cell = 0; cell < width * height; cell++) edit.set('elevation', cell, 9);
    edit.finish(STEP);
    bridge.settle();
    await bridge.idle();
    // The frames between two bands as one.
    const shown = told
      .filter((line) => /^(redraw|moved|settled|frame)/.test(line))
      .filter((line, at, kept) => line !== 'frame' || kept[at - 1] !== 'frame');
    const across = `0..${width - 1}`;
    expect(shown).toEqual([
      `redraw height ${across} x 0..${rows - 1}`,
      `moved ${across} x 0..${rows - 1}`,
      'frame',
      `redraw height ${across} x ${rows}..${2 * rows - 1}`,
      `moved ${across} x ${rows}..${2 * rows - 1}`,
      'frame',
      `redraw height ${across} x ${2 * rows}..${2 * rows}`,
      `moved ${across} x ${2 * rows}..${2 * rows}`,
      `settled ${across} x 0..${2 * rows}`,
    ]);
  });

  it('tells the layers each band, moves the objects a band covers and places the changed ones after the last', async () => {
    const width = 64;
    const rows = REDRAW_BAND_CELLS / width;
    const height = 2 * rows + 1;
    const { model, bridge, told } = bridged(() => undefined, width, height);
    const edit = model.editTerrain(null);
    // The mountain shades as the meadow did, so only the raised cell moves objects.
    const mountain = edit.nameIndex('patterns', 'mountain 01');
    for (let cell = 0; cell < width * height; cell++) edit.set('groundA', cell, mountain);
    const raised = { column: 10, row: rows + 5 };
    edit.set('elevation', raised.row * width + raised.column, 9);
    edit.set('objectType', 2 * width * 2 + 3, edit.nameIndex('objects', 'tree'));
    edit.finish(STEP);
    bridge.settle();
    await bridge.idle();
    const shown = told
      .filter((line) => /^(redraw|drawn|moved|objects|settled|frame)/.test(line))
      .filter((line, at, kept) => line !== 'frame' || kept[at - 1] !== 'frame');
    const across = `0..${width - 1}`;
    const { minCol, maxCol, minRow, maxRow } = shadeReachOfElevation(
      { minCol: raised.column, maxCol: raised.column, minRow: raised.row, maxRow: raised.row },
      width,
      height,
    );
    const bands = [
      `${across} x 0..${rows - 1}`,
      `${across} x ${rows}..${2 * rows - 1}`,
      `${across} x ${2 * rows}..${2 * rows}`,
    ];
    expect(shown).toEqual([
      `redraw ground ${bands[0]}`,
      `drawn ${bands[0]}`,
      'frame',
      `redraw ground ${bands[1]}`,
      `drawn ${bands[1]}`,
      `moved ${minCol}..${maxCol} x ${minRow}..${maxRow}`,
      'frame',
      `redraw ground ${bands[2]}`,
      `drawn ${bands[2]}`,
      'objects 3..3 x 2..2',
      `settled ${across} x 0..${2 * rows}`,
    ]);
  });

  describe('with a band queued', () => {
    const width = 64;
    const rows = REDRAW_BAND_CELLS / width;
    const height = 2 * rows + 1;
    const across = `0..${width - 1}`;
    /** A bridge whose first band of a whole-map raise is drawn and whose next waits for a frame. */
    const banded = async () => {
      const bound = bridged(() => undefined, width, height);
      const edit = bound.model.editTerrain(null);
      for (let cell = 0; cell < width * height; cell++) edit.set('elevation', cell, 9);
      edit.finish(STEP);
      await Promise.resolve();
      expect(bound.told.filter((line) => line.startsWith('redraw'))).toEqual([
        `redraw height ${across} x 0..${rows - 1}`,
      ]);
      return bound;
    };
    /** Lets every frame asked for so far, and the one each asks for after, pass. */
    const passFrames = async (): Promise<void> => {
      for (let band = 0; band < Math.ceil(height / rows); band++)
        await new Promise((passed) => setTimeout(passed));
    };

    it('draws nothing more of a terrain replaced before the band, and says so at the edit’s end', async () => {
      const { model, bridge, told } = await banded();
      const { terrain } = model.main;
      model.replaceTerrain(
        null,
        movedTerrain(terrain, resizeFrame(terrain, { width: width + 1, height, anchor: 'e' })),
        STEP,
        { columns: 1, rows: 0 },
      );
      await passFrames();
      bridge.settle();
      await bridge.idle();
      expect(told.filter((line) => /^(redraw|moved|settled|replaced)/.test(line))).toEqual([
        `redraw height ${across} x 0..${rows - 1}`,
        `moved ${across} x 0..${rows - 1}`,
        'replaced 1 0',
      ]);
    });

    it('draws nothing more once disposed before the band', async () => {
      const { bridge, told } = await banded();
      bridge.dispose();
      const before = told.length;
      await passFrames();
      expect(told.slice(before).filter((line) => line !== 'frame')).toEqual([]);
    });

    it('joins an edit made before the band to the rows left, and draws them from its first row', async () => {
      const { model, bridge, told } = await banded();
      // A cell of the first band, whose shade reaches its first row.
      const edit = model.editTerrain(null);
      edit.set('elevation', width + 10, 20);
      edit.finish(STEP);
      bridge.settle();
      await bridge.idle();
      const shown = told
        .filter((line) => /^(redraw|moved|settled|frame)/.test(line))
        .filter((line, at, kept) => line !== 'frame' || kept[at - 1] !== 'frame');
      const bands = [
        `0..${rows - 1}`,
        `0..${rows - 1}`,
        `${rows}..${2 * rows - 1}`,
        `${2 * rows}..${2 * rows}`,
      ];
      expect(shown).toEqual([
        ...bands.flatMap((band, at) => [
          ...(at === 0 ? [] : ['frame']),
          `redraw height ${across} x ${band}`,
          `moved ${across} x ${band}`,
        ]),
        `settled ${across} x 0..${2 * rows}`,
      ]);
    });
  });

  it('places the objects whose lanes changed after the ground is drawn', async () => {
    const { model, told } = bridged();
    const edit = model.editTerrain(null);
    edit.set('objectType', 7 * WIDTH * 2 + 9, edit.nameIndex('objects', 'tree'));
    edit.set('elevation', 0, 9);
    edit.finish(STEP);
    await Promise.resolve();
    expect(told).toEqual([
      'redraw height 0..2 x 0..0',
      'drawn 0..2 x 0..0',
      'moved 0..2 x 0..0',
      'objects 9..9 x 7..7',
    ]);
  });

  it('redraws the roads whose kind changed, and leaves the world as it is', async () => {
    const { model, told, lags } = bridged();
    const edit = model.editTerrain(null);
    const node = 7 * WIDTH * 2 + 9;
    edit.set('roads', node, 1);
    edit.finish(STEP);
    await Promise.resolve();
    const before = lags.length;
    told.length = 0;
    const rekind = model.editTerrain(null);
    rekind.set('roadKind', node, rekind.nameIndex('roadKinds', 'overlay road earth'));
    rekind.finish(STEP);
    await Promise.resolve();
    expect(told).toEqual(['road kinds 9,7']);
    expect(lags).toHaveLength(before);
  });

  it('redraws the objects whose tint changed, and leaves the world as it is', async () => {
    const { model, told, lags } = bridged();
    const edit = model.editTerrain(null);
    const node = 7 * WIDTH * 2 + 9;
    edit.set('objectType', node, edit.nameIndex('objects', 'tree'));
    edit.finish(STEP);
    await Promise.resolve();
    const before = lags.length;
    told.length = 0;
    const tint = model.editTerrain(null);
    tint.set('objectTint', node, DUSK);
    tint.finish(STEP);
    await Promise.resolve();
    expect(told).toEqual(['objects 9..9 x 7..7']);
    expect(lags).toHaveLength(before);
  });

  it('tells the shore waves at the edit’s end where objects changed', async () => {
    const { model, bridge, told } = bridged();
    const edit = model.editTerrain(null);
    edit.set('objectType', 7 * WIDTH * 2 + 9, edit.nameIndex('objects', 'tree'));
    edit.finish(STEP);
    await Promise.resolve();
    expect(told.filter((line) => line.startsWith('wave'))).toEqual([]);
    bridge.settle();
    await bridge.idle();
    expect(told.filter((line) => line.startsWith('wave'))).toEqual(['wave objects 9..9 x 7..7']);
  });

  it('says once that the world lags the map, and again after its next build was asked', async () => {
    const { model, bridge, lags } = bridged();
    const first = raiseAndPaint(model);
    first?.revert();
    expect(lags).toHaveLength(1);
    bridge.settle();
    await bridge.idle();
    first?.apply();
    expect(lags).toHaveLength(2);
  });

  it("asks for the world and finishes the ground at an edit's end, not while it is drawn", async () => {
    const { model, bridge, told } = bridged();
    raiseAndPaint(model);
    await Promise.resolve();
    expect(told.some((line) => line.startsWith('world') || line === 'finish')).toBe(false);
    told.length = 0;
    bridge.settle();
    await bridge.idle();
    // The minimap redraws the cells the region redraw took.
    expect(told).toEqual([
      'world',
      'waves 4..4 x 4..4',
      'heights',
      'colours settled',
      'finish',
      'settled 4..13 x 2..11',
    ]);
    told.length = 0;
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual([]);
  });

  it('draws nothing more once a terrain is put in place whole, and says so once at the edit’s end', async () => {
    const { model, bridge, told } = bridged();
    const { terrain } = model.main;
    const grown = movedTerrain(terrain, resizeFrame(terrain, { width: 62, height: 60, anchor: 'se' }));
    model.replaceTerrain(null, grown, STEP, { columns: 42, rows: 44 });
    raiseAndPaint(model);
    model.replaceTerrain(
      null,
      movedTerrain(
        model.main.terrain,
        resizeFrame(model.main.terrain, { width: 61, height: 60, anchor: 'w' }),
      ),
      STEP,
      { columns: 0, rows: 0 },
    );
    await Promise.resolve();
    bridge.settle();
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual(['replaced 42 44']);
  });

  it('draws a road as it is laid and asks for the world once at the end of an edit that changed the script, a road or a shoal', async () => {
    const { model, bridge, told } = bridged();
    model.setDocument(null, 'script', { ...model.main.script, units: [UNIT] }, ['units']);
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual(['units', 'world']);
    told.length = 0;
    model.setDocument(null, 'script', { ...model.main.script, units: [{ ...UNIT, hx: 4 }] }, ['units']);
    const edit = model.editTerrain(null);
    edit.set('roads', 5, 1);
    edit.flush();
    await Promise.resolve();
    expect(told).toEqual(['roads 5..5 x 0..0']);
    edit.finish(STEP);
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual(['roads 5..5 x 0..0', 'units', 'world']);
    told.length = 0;
    const shoal = model.editTerrain(null);
    shoal.addFish({ hx: 1, hy: 1, count: 3 });
    shoal.finish(STEP);
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual(['world']);
  });

  it('draws the units once at the end of an edit of many, before the next task, whatever an earlier end waits for', async () => {
    const { model, bridge, told, duringColours } = bridged();
    // An earlier edit's end still waits for the ground's colours.
    raiseAndPaint(model);
    let coloured = (): void => undefined;
    const colours = new Promise<void>((resolve) => {
      coloured = resolve;
    });
    duringColours(() => colours);
    bridge.settle();
    for (let hx = 0; hx < 3; hx++)
      model.setDocument(null, 'script', { ...model.main.script, units: [{ ...UNIT, hx }] }, ['units']);
    told.length = 0;
    bridge.settle();
    await Promise.resolve();
    expect(told.filter((each) => each === 'units')).toEqual(['units']);
    coloured();
    await bridge.idle();
    expect(told.filter((each) => each === 'units')).toEqual(['units']);
  });

  it('draws no units for a change of the rules, another scope’s units or a save between edits', async () => {
    const { model, bridge, told } = bridged();
    model.setDocument(null, 'script', { ...model.main.script, units: [UNIT] }, ['units']);
    bridge.settle();
    await bridge.idle();
    told.length = 0;
    model.setDocument(null, 'script', withRule(model, []), ['rules']);
    model.setDocument(SUB_MAP, 'script', { ...scopeOf(model, SUB_MAP).script, units: [UNIT] }, ['units']);
    model.setMeta({ ...model.meta }, []);
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual([]);
  });

  it('stands the units on raised ground at the end of an edit of the heights alone, and asks for no world', async () => {
    const { model, bridge, told, lags } = bridged();
    const edit = model.editTerrain(null);
    edit.set('elevation', 4 * WIDTH + 4, 50);
    edit.finish(STEP);
    bridge.settle();
    await bridge.idle();
    expect(told).toContain('heights');
    expect(told).not.toContain('world');
    expect(lags).toEqual([]);
  });

  it("lights the tints of one task's cells before the next task, and asks for no world", async () => {
    const { model, bridge, told } = bridged();
    const edit = model.editTerrain(null);
    edit.set('tints', 3 * WIDTH + 2, DUSK);
    edit.set('tints', 5 * WIDTH + 6, DUSK);
    edit.finish(STEP);
    await Promise.resolve();
    expect(told).toEqual(['tints 2..6 x 3..5']);
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual(['tints 2..6 x 3..5']);
  });

  it('asks for no world for a change of the rules alone, but for one whose rule lights the scene', async () => {
    const { model, bridge, told, lags } = bridged();
    model.setDocument(null, 'script', withRule(model, []), ['rules']);
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual([]);
    expect(lags).toEqual([]);
    model.setDocument(
      null,
      'script',
      withRule(model, [{ kind: 'tintArea', area: 'a1', tint: tintColour(DUSK), landOnly: false }]),
      ['rules'],
    );
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual(['world']);
  });

  it('asks for the world at a change of the rules alone while the newest world left its script out', async () => {
    const { model, bridge, told, leaveScriptOut } = bridged();
    leaveScriptOut();
    model.setDocument(null, 'script', withRule(model, []), ['rules']);
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual(['world']);
  });

  it('draws nothing for a text change, a hand-picked cell or a sub-map', async () => {
    const { model, bridge, told } = bridged();
    model.setDocument(null, 'texts', model.main.texts, ['texts']);
    const edit = model.editTerrain(null);
    edit.set('picks', 3, 1);
    edit.finish(STEP);
    const below = model.editTerrain(SUB_MAP);
    below.set('elevation', 0, 77);
    below.finish(STEP);
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual([]);
  });

  it("finishes no edit's end on a view that ended while the ground's colours were read", async () => {
    const { model, bridge, told, duringColours } = bridged();
    raiseAndPaint(model);
    await Promise.resolve();
    told.length = 0;
    duringColours(() => bridge.dispose());
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual(['world', 'waves 4..4 x 4..4', 'heights', 'colours settled']);
    bridge.settle();
    await bridge.idle();
    expect(told).toEqual(['world', 'waves 4..4 x 4..4', 'heights', 'colours settled']);
  });

  it('builds the world again and draws the units after an edit made before it listened', async () => {
    const { bridge, read, told, lags } = bridged((model) =>
      model.setDocument(null, 'script', { ...model.main.script, units: [UNIT] }, ['units']),
    );
    bridge.catchUp(read);
    await bridge.idle();
    expect([told, lags]).toEqual([['units', 'world'], [0]]);
  });

  it('asks for nothing when the world shown was built from the documents as they stand', async () => {
    const { bridge, read, told, lags } = bridged();
    bridge.catchUp(read);
    await bridge.idle();
    expect([told, lags]).toEqual([[], []]);
  });

  it('hears nothing once disposed', async () => {
    const { model, bridge, told } = bridged();
    bridge.dispose();
    raiseAndPaint(model);
    await Promise.resolve();
    expect(told).toEqual([]);
  });
});

describe('the history of a view', () => {
  const change = () => ({ ...STEP, subMap: null, bytes: 1, apply: () => undefined, revert: () => undefined });

  it("settles at every edit's end: a lone change, a group's end, an undo and a redo", () => {
    let settled = 0;
    const history = settlingHistory(createHistory(), () => settled++);
    history.record(change());
    expect(settled).toBe(1);
    history.begin(STEP.name);
    history.record(change());
    history.record(change());
    expect(settled).toBe(1);
    history.end();
    expect(settled).toBe(2);
    expect(history.undo()).not.toBeNull();
    expect(history.redo()).not.toBeNull();
    expect(settled).toBe(4);
    expect(history.nextUndo?.name).toEqual(STEP.name);
  });

  it('does not settle for an undo with nothing to undo', () => {
    let settled = 0;
    const history = settlingHistory(createHistory(), () => settled++);
    expect(history.undo()).toBeNull();
    expect(history.redo()).toBeNull();
    expect(settled).toBe(0);
  });
});
