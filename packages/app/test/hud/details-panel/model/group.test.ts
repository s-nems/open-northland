import { JOB_CARRIER, JOB_CIVILIST } from '@open-northland/content/catalog/jobs';
import { cellAnchorNode, type Entity, systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '../../../../src/game/rules.js';
import { ARMED, isPlayedAs, sandboxContent } from '../../../../src/game/sandbox/index.js';
import { isSettler, isVehicle, playedJobType } from '../../../../src/game/snapshot/index.js';
import { jobDisplayName } from '../../../../src/hud/details-panel/model/context.js';
import {
  ALL_SCOPE,
  buildUnitPanelModel,
  type GroupPanelModel,
  type GroupScopeModel,
} from '../../../../src/hud/details-panel/model/index.js';
import { createSceneSim } from '../../../../src/scenes/index.js';
import { groupPanelScene, groupSelectionScene } from '../../../../src/scenes/interface/group-panel.js';
import { vehicleDockFleetScene } from '../../../../src/scenes/vehicles/vehicle-dock-fleet.js';
import { ctxOf, sandboxCtx, snapshotOf } from '../../../support/sandbox.js';

/** A land cell west of the fleet scene's coast. */
const SHORE_CELL = { x: 4, y: 4 } as const;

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

  it('titles the group by settlers and vehicles and lists every member once', () => {
    expect(model.title).toBe('35 osadników · 3 wehikuły');
    expect(model.members).toHaveLength(38);
    expect(new Set(model.members.map((m) => m.id)).size).toBe(38);
    expect(model.orders).toBe(true);
  });

  it('opens with the whole group, then one tab per kind, fighters first', () => {
    expect(model.scopes[0]?.key).toBe(ALL_SCOPE);
    expect(model.scopes.map((s) => `${s.label} ${s.ids.length}`)).toEqual([
      'Wszyscy 38',
      'Włócznicy 6',
      'Miecznicy 8',
      'Łucznicy 12',
      'Katapulty 2',
      'Wózki ręczne 1',
      'Budowniczowie 4',
      'Cywile 2',
      'Kobiety 3',
    ]);
    expect(model.members.map((m) => m.kind)).toEqual(
      model.scopes.slice(1).flatMap((s) => s.ids.map(() => s.key)),
    );
  });

  it('gives a soldier class its weapon for a tab icon and the rest a glyph', () => {
    expect(scope(model, 'Łucznicy').icon).toEqual({ good: 'bow_short' });
    expect(scope(model, 'Katapulty').icon).toEqual({ glyph: 'siege' });
    expect(scope(model, 'Kobiety').icon).toEqual({ glyph: 'woman' });
    expect(model.scopes[0]?.icon).toEqual({ glyph: 'people' });
  });

  it('counts the gear a scope wears and carries, with the sips its draughts hold', () => {
    const archers = scope(model, 'Łucznicy');
    const gear = Object.fromEntries(archers.gear.map((row) => [row.gear, row]));
    expect(gear.weapon?.items.map((i) => [i.goodId, i.count])).toEqual([['bow_short', 12]]);
    expect(gear.armor?.items.map((i) => [i.goodId, i.count])).toEqual([['armor_leather', 12]]);
    expect(gear.armor?.bare).toEqual([]);
    const bag = gear.misc?.items.map((i) => [i.goodId, i.count, i.sips]);
    // Equal counts sort by name: the large healing potion before the small food potion.
    expect(bag).toEqual([
      ['potion_heal_big', 6, 30],
      ['potion_food_small', 6, 12],
    ]);
    expect(gear.misc?.bare).toHaveLength(6);
    expect(gear.tool).toEqual({ gear: 'tool', items: [], bare: [] });
  });

  it('marks each member who carries mead', () => {
    const marked = company(() => true, groupSelectionScene).members.filter((m) => m.carriesMead);
    expect(marked.map((m) => m.kindLabel)).toEqual([
      'Miecznik (długi miecz)',
      'Miecznik (długi miecz)',
      'Łucznik',
      'Łucznik',
    ]);
    expect(model.members.some((m) => m.carriesMead)).toBe(false);
  });

  it("keeps the whole group's lines in every tab, empty where the tab holds nobody for them", () => {
    const builders = scope(model, 'Budowniczowie');
    const gear = Object.fromEntries(builders.gear.map((row) => [row.gear, row]));
    expect(builders.gear.map((row) => row.gear)).toEqual(['weapon', 'armor', 'boots', 'tool', 'misc']);
    expect(gear.weapon).toEqual({ gear: 'weapon', items: [], bare: [] });
    expect(gear.tool?.items.map((i) => [i.goodId, i.count])).toEqual([['tool_iron', 4]]);
    expect(builders.military?.count).toBe(0);
    expect(builders.siege?.ids).toEqual([]);
  });

  it('gives a group without catapults no siege strip', () => {
    const settlers = company((kind) => kind === 'settler');
    expect(settlers.scopes.every((s) => s.siege === null)).toBe(true);
  });

  it('reads the fighters stance and regeneration only over fighters', () => {
    const all = model.scopes[0];
    expect(all?.military?.count).toBe(26);
    expect(all?.military?.regeneration).toBe(true);
    expect(scope(model, 'Kobiety').military?.count).toBe(0);
  });

  it('offers the catapults their own stance', () => {
    const all = model.scopes[0];
    expect(all?.siege?.ids).toHaveLength(2);
    expect(all?.siege?.stance).toBe('hold');
    expect(scope(model, 'Wózki ręczne').siege?.ids).toEqual([]);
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

  it('gives every member its health and every settler its hunger', () => {
    const spearmen = new Set(scope(model, 'Włócznicy').ids);
    const wounded = model.members.filter((m) => spearmen.has(m.id) && (m.healthPct ?? 100) < 100);
    expect(wounded.map((m) => m.healthPct)).toEqual([18, 18]);
    const settlers = model.members.filter((m) => m.look === 'settler');
    expect(settlers.every((m) => m.hungerPct !== null)).toBe(true);
    const vehicles = model.members.filter((m) => m.look === 'vehicle');
    expect(vehicles.every((m) => m.healthPct !== null && m.hungerPct === null)).toBe(true);
  });

  it('titles a group of one kind by that kind', () => {
    const sim = createSceneSim(groupPanelScene);
    const snapshot = sim.snapshot();
    const archers = snapshot.entities
      .filter((e) => isPlayedAs(sim, e.id as Entity, ARMED.shortBow))
      .map((e) => e.id);
    const model = buildUnitPanelModel(snapshot, new Set(archers), ctxOf(sim));
    expect(model.kind === 'group' && model.title).toBe('Łucznicy · 12');
    expect(model.kind === 'group' && model.scopes).toHaveLength(1);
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

  it("names each child by its own job, under the children's one plural", () => {
    const BABY = 1;
    const GIRL = 2;
    const snapshot = snapshotOf([
      {
        id: BABY,
        components: {
          Settler: { tribe: 1, jobType: JOB_CIVILIST },
          Female: {},
          Age: { ticks: 0, stage: 'baby' },
        },
      },
      {
        id: GIRL,
        components: {
          Settler: { tribe: 1, jobType: JOB_CIVILIST },
          Female: {},
          Age: { ticks: systems.CHILD_AGE_TICKS, stage: 'child' },
        },
      },
    ]);
    const ctx = sandboxCtx();
    const model = buildUnitPanelModel(snapshot, new Set([BABY, GIRL]), ctx);
    if (model.kind !== 'group') throw new Error(`expected a group, got ${model.kind}`);
    const labelOf = (id: number) => model.members.find((m) => m.id === id)?.kindLabel;
    const nameOf = (id: number) => {
      const entity = snapshot.entities.find((e) => e.id === id);
      const played = entity === undefined ? undefined : playedJobType(sandboxContent(), entity);
      return played === undefined ? undefined : jobDisplayName(ctx, played);
    };
    expect([labelOf(BABY), labelOf(GIRL)]).toEqual([nameOf(BABY), nameOf(GIRL)]);
    expect(labelOf(BABY)).not.toBe(labelOf(GIRL));
    expect(model.scopes).toHaveLength(1);
  });

  it('gives a vehicle-only group no orders medallion', () => {
    const vehicles = company((kind) => kind === 'vehicle');
    expect(vehicles.title).toBe('3 wehikuły');
    expect(vehicles.scopes.map((s) => s.label)).toEqual(['Wszyscy', 'Katapulty', 'Wózki ręczne']);
    expect(vehicles.orders).toBe(false);
  });
});
