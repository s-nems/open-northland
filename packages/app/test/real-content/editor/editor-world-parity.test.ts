import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { lowerMapScript } from '@open-northland/content/map/loader';
import { createHistory } from '@open-northland/editor/history';
import { type MapModel, NO_OBJECT, openMapModel, type TerrainEdit } from '@open-northland/editor/model';
import { drawnScript } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { loadMapDocuments } from '../../../../editor-ui/src/save/documents.js';
import type { EditorWorld } from '../../../../editor-ui/src/view/world/build.js';
import { createEditorWorldBuilder } from '../../../../editor-ui/src/view/world/rebuild.js';
import { samePlain } from '../../../../editor-ui/src/view/world/same-plain.js';
import { createTerrainOutbox } from '../../../../editor-ui/src/view/world/terrain-post.js';
import { appliedDelta, worldDelta } from '../../../../editor-ui/src/view/world/world-delta.js';
import { hasRealIr, loadContentUnderTest, rawIrUnderTest, servedContentFile } from '../helpers.js';

/**
 * The parity guard of the editor's world as the view gets it: random runs of unit moves, strokes of the
 * ground, the heights and the road, landscape objects taken off, undos and redos on a real map, each
 * world posted through its change from the world before, against the world a fresh build makes of the
 * same documents. A world kept for documents seen before, a terrain lowered again where it changed and
 * a post that carries only what changed must each give exactly that world.
 */

/** A small skirmish: a fresh build of the whole map follows every step. */
const MAP_ID = 'zgielk2';
const TIMEOUT_MS = 300_000;
const STEPS = 14;
const SEED = 11;
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
/** How far a unit moves, in nodes either way, and the most cells a stroke's square reaches from its
 *  middle, which stands this many cells inside the map. */
const MOVE_NODES = 3;
const STROKE_REACH = 5;
const STROKE_MARGIN = 20;
/** How much a stroke raises a cell, wrapped below the highest a cell takes, and how many objects an
 *  edit takes off. */
const RAISE = 7;
const MAX_HEIGHT = 256;
const OBJECTS_TAKEN = 25;
const NODES_PER_CELL = 2;
const ROAD = 1;

/** A seeded draw of a whole number below `n`, the same on every run. */
function drawsOf(seed: number): (n: number) => number {
  let state = seed;
  return (n) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % n;
  };
}

describe.skipIf(!hasRealIr())('the editor world as the view gets it', () => {
  it(
    'every world after random edits, undos and redos equals a fresh build of the documents',
    async () => {
      const ir = rawIrUnderTest() as ContentIr;
      const names = mapContentNamesOf(ir);
      if (names === null) throw new Error('the IR under test has no ground rows');
      const loaded = await loadMapDocuments(MAP_ID, names, servedContentFile, false);
      if (loaded.map === null) throw new Error(`${MAP_ID} does not open in the editor`);
      const model: MapModel = openMapModel(loaded.map, loaded.assets);
      const { merge } = await loadContentUnderTest();
      const content = { ir, content: merge.content };
      const lowered = () =>
        lowerMapScript(drawnScript(model.main.script), ir, {
          texts: model.main.texts,
          meta: model.meta,
          mainScript: null,
        });
      const outbox = createTerrainOutbox(model, null);
      const build = createEditorWorldBuilder(content);
      // The worker gets a structured clone of each request, never the model's own lanes.
      const request = () => structuredClone({ terrain: outbox.take(), ...lowered() });
      const history = createHistory();
      const draw = drawsOf(SEED);
      const { width, height } = model.main.terrain;
      const stroke = (write: (edit: TerrainEdit, column: number, row: number) => void) => {
        const edit = model.editTerrain(null);
        const middleColumn = STROKE_MARGIN + draw(width - 2 * STROKE_MARGIN);
        const middleRow = STROKE_MARGIN + draw(height - 2 * STROKE_MARGIN);
        const reach = 1 + draw(STROKE_REACH);
        for (let row = middleRow - reach; row <= middleRow + reach; row++)
          for (let column = middleColumn - reach; column <= middleColumn + reach; column++)
            write(edit, column, row);
        const change = edit.finish(STEP);
        if (change !== null) history.record(change);
      };
      const edits: Readonly<Record<string, () => void>> = {
        move() {
          const before = model.main.script;
          const at = draw(before.units.length);
          const shift = () => draw(2 * MOVE_NODES + 1) - MOVE_NODES;
          const units = before.units.map((unit, index) =>
            index === at
              ? { ...unit, hx: Math.max(0, unit.hx + shift()), hy: Math.max(0, unit.hy + shift()) }
              : unit,
          );
          const after = { ...before, units };
          const set = (script: typeof before) => model.setDocument(null, 'script', script, ['units']);
          set(after);
          history.record({
            stage: 'players',
            subMap: null,
            name: { key: 'test', params: {} },
            bytes: 0,
            apply: () => set(after),
            revert: () => set(before),
          });
        },
        raise: () =>
          stroke((edit, column, row) => {
            const cell = row * width + column;
            edit.set(
              'elevation',
              cell,
              ((model.main.terrain.lanes.elevation[cell] ?? 0) + RAISE) % MAX_HEIGHT,
            );
          }),
        ground() {
          const { groundA } = model.main.terrain.lanes;
          const pattern = groundA[draw(groundA.length)] ?? 0;
          stroke((edit, column, row) => {
            edit.set('groundA', row * width + column, pattern);
            edit.set('groundB', row * width + column, pattern);
          });
        },
        road: () =>
          stroke((edit, column, row) =>
            edit.set('roads', NODES_PER_CELL * row * NODES_PER_CELL * width + NODES_PER_CELL * column, ROAD),
          ),
        objects() {
          const { objectType } = model.main.terrain.lanes;
          const edit = model.editTerrain(null);
          let taken = 0;
          for (
            let node = draw(objectType.length);
            node < objectType.length && taken < OBJECTS_TAKEN;
            node++
          ) {
            if (objectType[node] === NO_OBJECT) continue;
            edit.set('objectType', node, NO_OBJECT);
            taken++;
          }
          const change = edit.finish(STEP);
          if (change !== null) history.record(change);
        },
        undo: () => history.undo(),
        redo: () => history.redo(),
      };
      const kinds = Object.keys(edits);
      let posted: EditorWorld = build(request());
      let received = appliedDelta(null, structuredClone(worldDelta(null, posted)));
      for (let step = 0; step < STEPS; step++) {
        const kind = kinds[draw(kinds.length)] ?? 'undo';
        edits[kind]?.();
        const world = build(request());
        received = appliedDelta(received, structuredClone(worldDelta(posted, world)));
        posted = world;
        const fresh = createEditorWorldBuilder(content)({
          terrain: { kind: 'whole', terrain: structuredClone(model.main.terrain) },
          ...lowered(),
        });
        for (const part of Object.keys(fresh) as (keyof EditorWorld)[])
          expect({ step, kind, part, same: samePlain(received[part], fresh[part]) }).toEqual({
            step,
            kind,
            part,
            same: true,
          });
      }
    },
    TIMEOUT_MS,
  );
});
