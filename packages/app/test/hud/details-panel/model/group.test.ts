import { ANIMAL_TRIBE_WOLVES } from '@open-northland/content/catalog/animal-tribes';
import { JOB_CARRIER, JOB_HERO } from '@open-northland/content/catalog/jobs';
import { cellAnchorNode } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { isSettler, isVehicle } from '@open-northland/world/game/snapshot/index';
import { describe, expect, it } from 'vitest';
import { groupPanelModel } from '../../../../src/hud/details-panel/model/group.js';
import {
  buildUnitPanelModel,
  type GroupPanelModel,
  type GroupScopeModel,
} from '../../../../src/hud/details-panel/model/index.js';
import { createSceneSim } from '../../../../src/scenes/index.js';
import { groupPanelScene } from '../../../../src/scenes/interface/group-panel.js';
import { vehicleDockFleetScene } from '../../../../src/scenes/vehicles/vehicle-dock-fleet.js';
import { ctxOf, sandboxCtx, snapshotOf } from '../../../support/sandbox.js';

/** A land cell west of the fleet scene's coast. */
const SHORE_CELL = { x: 4, y: 4 } as const;

/** The job row's hero number for the hero without a weapon. */
const UNARMED_HERO = 1;

/** The scene's whole company, boxed: 35 settlers, two catapults and a handcart. */
function company(
  select: (kind: 'settler' | 'vehicle') => boolean = () => true,
  scene = groupPanelScene,
): GroupPanelModel {
  const sim = createSceneSim(scene);
  const snapshot = sim.snapshot();
  const ids = snapshot.entities
    .filter((e) => (isSettler(e) && select('settler')) || (isVehicle(e) && select('vehicle')))
    .map((e) => e.id);
  const model = buildUnitPanelModel(snapshot, new Set(ids), ctxOf(sim));
  if (model.kind !== 'group') throw new Error(`expected a group, got ${model.kind}`);
  return model;
}

function scope(model: GroupPanelModel, label: string): GroupScopeModel {
  const found = model.scopes.find((s) => s.label === label);
  if (found === undefined)
    throw new Error(`no scope ${label}: ${model.scopes.map((s) => s.label).join(', ')}`);
  return found;
}

describe('group panel model', () => {
  const model = company();

  it('offers the catapults their own stance', () => {
    const all = model.scopes[0];
    expect(all?.siege?.ids).toHaveLength(2);
    expect(all?.siege?.stance).toBe('hold');
    expect(scope(model, 'Wózki ręczne').siege?.ids).toEqual([]);
  });

  it('gives each settler its energy and stamina left, and a vehicle neither', () => {
    const shown = (look: 'settler' | 'vehicle') =>
      model.members.filter((m) => m.look === look).map((m) => m.needs);
    // The scene's weary swordsmen.
    expect(shown('settler')).toContainEqual({ hungerPct: 75, fatiguePct: 40 });
    expect(shown('settler')).not.toContain(null);
    expect(shown('vehicle')).toEqual([null, null, null]);
  });

  it('lists the ships a dock order moors and none to land at sea, only for a group of ships alone', () => {
    const ships = company((kind) => kind === 'vehicle', vehicleDockFleetScene);
    const fleet = ships.scopes[0]?.fleet;
    expect(fleet?.ids).toEqual(ships.members.map((m) => m.id));
    expect(fleet?.ids).toHaveLength(5);
    expect(fleet?.landable).toEqual([]);
    expect(model.scopes.every((s) => s.fleet === null)).toBe(true);
    // Moored, each ship's lone rider may step ashore, but nobody besides its commander rides.
    const fleetSim = createSceneSim(vehicleDockFleetScene);
    fleetSim.step(); // seats the crews the scene's setup spawns
    const moored = structuredClone(fleetSim.snapshot());
    for (const e of moored.entities) {
      const vehicle = e.components.Vehicle as { moored?: boolean } | undefined;
      if (vehicle !== undefined) vehicle.moored = true;
    }
    const docked = buildUnitPanelModel(moored, new Set(fleet?.ids), ctxOf(fleetSim));
    if (docked.kind !== 'group') throw new Error(`expected a group, got ${docked.kind}`);
    expect(docked.scopes[0]?.fleet?.landable).toEqual(fleet?.ids);
    expect(docked.scopes[0]?.fleet?.passengersLandable).toEqual([]);
    // A settler on the shore selected with the ships makes a mixed group, which gets no ship row.
    const sim = createSceneSim(vehicleDockFleetScene);
    const shore = cellAnchorNode(SHORE_CELL.x, SHORE_CELL.y);
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: JOB_CARRIER,
      tribe: PRIMARY_TRIBE,
      owner: HUMAN_PLAYER,
      x: shore.hx,
      y: shore.hy,
    });
    sim.step();
    const snapshot = sim.snapshot();
    const ids = snapshot.entities.filter((e) => isVehicle(e) || isSettler(e)).map((e) => e.id);
    const mixed = buildUnitPanelModel(snapshot, new Set(ids), ctxOf(sim));
    if (mixed.kind !== 'group') throw new Error(`expected a group, got ${mixed.kind}`);
    expect(mixed.members.some((m) => m.look === 'settler')).toBe(true);
    expect(mixed.scopes.every((s) => s.fleet === null)).toBe(true);
  });

  it('groups a person in animal form under the species name and the person’s own name', () => {
    const snapshot = snapshotOf([
      {
        id: 1,
        components: {
          Owner: { player: HUMAN_PLAYER },
          Settler: { tribe: ANIMAL_TRIBE_WOLVES, jobType: null },
          AnimalForm: { animal: true, name: { pool: 'viking-male', name: 'Bryn' } },
          Health: { hitpoints: 10, max: 10 },
        },
      },
    ]);
    const model = groupPanelModel(sandboxCtx(), snapshot, snapshot.entities);
    expect(model.members[0]).toMatchObject({
      kind: `animal:${ANIMAL_TRIBE_WOLVES}`,
      kindLabel: 'wolf',
      name: 'Bryn',
    });
  });

  it('gives a hero health and no needs', () => {
    const ctx = {
      ...sandboxCtx(),
      jobs: [
        {
          typeId: JOB_HERO,
          id: 'hero_unarmed',
          allowedAtomics: [],
          forbiddenAtomics: [],
          plays: { profession: JOB_HERO, hero: UNARMED_HERO },
        },
      ],
    };
    const snapshot = snapshotOf([
      {
        id: 1,
        components: {
          Owner: { player: HUMAN_PLAYER },
          Settler: { tribe: PRIMARY_TRIBE, jobType: JOB_HERO },
          SettlerNeeds: { hunger: 0, fatigue: 0, enjoyment: 0, piety: 0, asOf: 0, drain: 'none' },
          Health: { hitpoints: 10, max: 10 },
        },
      },
    ]);
    expect(groupPanelModel(ctx, snapshot, snapshot.entities).members[0]).toMatchObject({
      healthPct: 100,
      needs: null,
    });
  });

  it('makes one settler boxed with a vehicle a group, not the settler panel', () => {
    const sim = createSceneSim(groupPanelScene);
    const snapshot = sim.snapshot();
    const settler = snapshot.entities.find(isSettler);
    const vehicle = snapshot.entities.find(isVehicle);
    if (settler === undefined || vehicle === undefined) throw new Error('scene: no settler or vehicle');
    const model = buildUnitPanelModel(snapshot, new Set([settler.id, vehicle.id]), ctxOf(sim));
    expect(model.kind).toBe('group');
  });
});
