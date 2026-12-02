import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { openMapModel } from '@open-northland/editor/model';
import { nodeOfPosition, type WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { lowerMapScript, mapContentNamesOf } from '../../../src/content/map/loader.js';
import { loadMapDocuments } from '../../../src/entries/editor/save/documents.js';
import { drawnScript } from '../../../src/entries/editor/view/world/drawn-script.js';
import { createEditorWorldBuilder } from '../../../src/entries/editor/view/world/rebuild.js';
import { drawUnitEdits, joinUnits } from '../../../src/entries/editor/view/world/unit-edits.js';
import { unitEntitiesAt } from '../../../src/entries/editor/view/world-units.js';
import { positionOf } from '../../../src/game/snapshot/index.js';
import { hasRealIr, loadContentUnderTest, mapsDir, rawIrUnderTest } from '../helpers.js';

/**
 * The unit edits the editor's view draws over the world it shows (`drawUnitEdits`) against the world
 * built from the edited documents: each unit that world places stands where and as the view drew it,
 * and one it refuses is drawn no more once it is shown.
 */

type Unit = ScriptDocument['units'][number];
type Entity = WorldSnapshot['entities'][number];

const MAPS = ['walhalla', 'wielka_kolonizacja_iii_1_0'];
const TIMEOUT_MS = 600_000;
/** Units of each kind moved, and the node steps they move by: odd rows among them. */
const MOVED_EACH = 5;
const STEPS = [
  [1, 1],
  [2, 0],
  [-1, 1],
  [0, 2],
  [3, 1],
] as const;
/** Node columns a placed copy stands from the unit it copies. */
const COPY_STEP = 4;
/** Components the view draws a unit by, but where it stands. */
const LOOK = ['Owner', 'Building', 'Settler', 'Person', 'Female', 'Vehicle', 'Equipment', 'Signpost'];

const fetchServed = async (path: string): Promise<Response> => {
  const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
  return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 });
};

/** Whether `entity` took a step in its world's first tick, which each world picks anew. */
const walks = (entity: Entity) =>
  entity.components.MoveGoal !== undefined || entity.components.PathFollow !== undefined;

/** How `entity` is drawn: its look and where it stands, its node alone where either world walks it. */
function drawnForm(entity: Entity | undefined, walking: boolean) {
  const at = entity === undefined ? undefined : positionOf(entity);
  if (entity === undefined || at === undefined) return undefined;
  return [walking ? nodeOfPosition(at.x, at.y) : at, ...LOOK.map((name) => entity.components[name])];
}

describe.skipIf(!hasRealIr())('the unit edits drawn before the editor world is rebuilt', () => {
  it.each(MAPS)(
    '%s: moved, placed and deleted units stand as the rebuilt world places them, refused ones go',
    async (mapId) => {
      const ir = rawIrUnderTest() as ContentIr;
      const names = mapContentNamesOf(ir);
      if (names === null) throw new Error('the IR under test has no ground rows');
      const loaded = await loadMapDocuments(mapId, names, fetchServed, false);
      if (loaded.map === null) throw new Error(`${mapId} does not open in the editor`);
      const model = openMapModel(loaded.map, loaded.assets);
      const { merge } = await loadContentUnderTest();
      const build = createEditorWorldBuilder({ ir, content: merge.content });
      const lowered = (units: readonly Unit[]) =>
        lowerMapScript(drawnScript({ ...model.main.script, units: [...units] }), ir, {
          texts: model.main.texts,
          meta: model.meta,
        });
      const before = model.main.script.units;
      const opened = build({ terrain: { kind: 'whole', terrain: model.main.terrain }, ...lowered(before) });
      const join = joinUnits(opened.snapshot, before);

      // Of each kind, units the world placed: some moved, one deleted, one copied a few nodes on.
      const placed = (kind: Unit['kind']) =>
        before.filter((unit) => unit.kind === kind && join.entities.has(unit.id));
      const moved = new Map<string, Unit>();
      const deleted = new Set<string>();
      const copies: Unit[] = [];
      let nextId = Math.max(...before.map((unit) => Number(unit.id.slice(1)))) + 1;
      for (const kind of ['building', 'person', 'animal'] as const) {
        const own = placed(kind);
        own.slice(0, MOVED_EACH).forEach((unit, at) => {
          const [dx, dy] = STEPS[at % STEPS.length] ?? [0, 0];
          moved.set(unit.id, { ...unit, hx: unit.hx + dx, hy: unit.hy + dy });
        });
        const gone = own.at(-1);
        if (gone !== undefined) deleted.add(gone.id);
        const copied = own.at(-2);
        if (copied !== undefined) copies.push({ ...copied, id: `u${nextId++}`, hx: copied.hx + COPY_STEP });
      }
      const after = [
        ...before.filter((unit) => !deleted.has(unit.id)).map((unit) => moved.get(unit.id) ?? unit),
        ...copies,
      ];
      const drawn = drawUnitEdits(join, after);
      const rebuilt = build({ terrain: null, ...lowered(after) });
      const drawnJoin = joinUnits(drawn.snapshot, after);
      const rebuiltJoin = joinUnits(rebuilt.snapshot, after);

      let compared = 0;
      for (const unit of after) {
        const there = rebuiltJoin.entities.get(unit.id);
        const here = drawnJoin.entities.get(unit.id);
        if (there === undefined || !drawn.edited.has(unit.id)) continue;
        const walking = walks(there) || (here !== undefined && walks(here));
        expect([unit.id, drawnForm(here, walking)]).toEqual([unit.id, drawnForm(there, walking)]);
        compared++;
      }
      expect(compared).toBeGreaterThan(MOVED_EACH);
      for (const unit of before.filter((each) => deleted.has(each.id)))
        expect(unitEntitiesAt(drawn.snapshot, unit.hx, unit.hy)).toBe(
          unitEntitiesAt(rebuilt.snapshot, unit.hx, unit.hy),
        );
      // Once the rebuilt world is shown, nothing it refused is drawn.
      expect(drawUnitEdits(rebuiltJoin, after).snapshot).toBe(rebuilt.snapshot);
    },
    TIMEOUT_MS,
  );
});
