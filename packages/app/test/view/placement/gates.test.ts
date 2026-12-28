import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { BUILDING_HOME_00, BUILDING_JOINERY_03 } from '@open-northland/content/catalog/ids/index';
import { TERRAIN_IMPASSABLE } from '@open-northland/content/catalog/terrain';
import {
  cellAnchorNode,
  components,
  type Entity,
  FOG_MODE,
  FOG_STATE,
  type FogView,
  halfCellMapFromCells,
  positionOfNode,
  Simulation,
} from '@open-northland/sim';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { ARMED, resolveWorldContent, spawnSandboxSettler } from '@open-northland/world/game/sandbox/index';
import { sandboxPalisadeTypes } from '@open-northland/world/game/sandbox/palisades';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { makeOverlayFrameSource } from '@open-northland/world-view/placement/overlay';
import { describe, expect, it, vi } from 'vitest';
import { placing } from '../../../../sim/test/fixtures/buildings.js';
import { createPlacementGates, type PlacementGates } from '../../../src/view/placement/gates.js';
import { createFogGates } from '../../../src/view/projections/index.js';

const MAP_W = 24;
const MAP_H = 12;
const VIKING = 1;
const FRANK = 2;
/** The enemy swordsman's cell, and a site two cells off him against one across the map. */
const RAIDER = { x: 6, y: 4 };
const NEAR = cellAnchorNode(8, 4);
const FAR = cellAnchorNode(18, 8);
/** Still in his sight, yet clear of him with a home's whole plot. */
const BESIDE = cellAnchorNode(13, 4);
const POST = cellAnchorNode(1, 11);
/** A screen that frames the whole field at scale 1. */
const WIDE_SCREEN = { width: 1920, height: 1080 };

/** The sandbox content every field of these cases resolves, whose looks the gates name. */
const SANDBOX_CONTENT = resolveWorldContent(grassTerrain(MAP_W, MAP_H), {});
const lookOf = (typeId: number, tribe: number): number => placing(SANDBOX_CONTENT, typeId, tribe).look;
const HOME_VIKING = lookOf(BUILDING_HOME_00, VIKING);
const HOME_FRANK = lookOf(BUILDING_HOME_00, FRANK);
const JOINERY_VIKING = lookOf(BUILDING_JOINERY_03, VIKING);

/** Let the inline host's answers land: each resolves one microtask after it was asked. */
const landed = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function openField(seatPost = true): {
  sim: Simulation;
  gates: PlacementGates;
  fog: ReturnType<typeof createFogGates>;
} {
  const terrain = grassTerrain(MAP_W, MAP_H);
  const sim = new Simulation({
    seed: 1,
    content: resolveWorldContent(terrain, {}),
    map: { ...halfCellMapFromCells(terrain), landscapes: { types: sandboxPalisadeTypes(), placements: [] } },
  });
  // Every house is unlocked, so the ground alone decides.
  sim.enqueueSetup({ kind: 'setProfessionProgression', enabled: false });
  sim.step();
  // A post of the seat's in a corner, whose site reach spans the field and outlives the settlers the
  // cases clear away.
  if (seatPost) {
    const post = sim.world.create();
    sim.world.add(post, components.Position, positionOfNode(POST.hx, POST.hy));
    sim.world.add(post, components.Owner, { player: HUMAN_PLAYER });
    sim.world.add(post, components.Signpost, { links: [] });
  }
  const fog = createFogGates();
  fog.setFrame(null); // fog off: only the placement rules decide
  return { sim, gates: createPlacementGates(inlineSessionHost(sim), fog, HUMAN_PLAYER), fog };
}

describe('placement gates - the ground an enemy army contests', () => {
  it('asks afresh for signpost clicks instead of trusting the held preview answer', async () => {
    const { sim, fog } = openField();
    const host = inlineSessionHost(sim);
    let allowed = true;
    const probe = vi.spyOn(host, 'signpostProbe').mockImplementation(async (_player, area) => ({
      area,
      accepted: new Uint8Array((area.maxHx - area.minHx + 1) * (area.maxHy - area.minHy + 1)).fill(
        allowed ? 1 : 0,
      ),
      key: String(allowed),
    }));
    const gates = createPlacementGates(host, fog, HUMAN_PLAYER);
    expect(gates.canPlaceSignpostAt(FAR.hx, FAR.hy)).toBe(false);
    expect(gates.signpostAnswerAt(FAR.hx, FAR.hy)).toBeUndefined();
    const unanswered = gates.answersVersion();
    await landed();
    expect(gates.canPlaceSignpostAt(FAR.hx, FAR.hy)).toBe(true);
    expect(gates.signpostAnswerAt(FAR.hx, FAR.hy)).toBe(true);
    expect(gates.answersVersion()).not.toBe(unanswered);
    const previewCalls = probe.mock.calls.length;
    allowed = false; // No blocker change: the held preview still admits this node.
    await expect(gates.askPlaceSignpostAt(FAR.hx, FAR.hy)).resolves.toBe(false);
    expect(probe.mock.calls.length).toBe(previewCalls + 1);
    allowed = true;
    await expect(gates.askPlaceSignpostAt(FAR.hx, FAR.hy)).resolves.toBe(true);
    vi.spyOn(fog, 'seesNode').mockReturnValue(false);
    const callsBeforeHiddenClick = probe.mock.calls.length;
    await expect(gates.askPlaceSignpostAt(FAR.hx, FAR.hy)).resolves.toBe(false);
    expect(probe.mock.calls.length).toBe(callsBeforeHiddenClick);
  });

  it('refuses the click and the ghost beside an enemy soldier, and admits them again once he is gone', async () => {
    const { sim, gates } = openField();
    // Unanswered ground is refused until the host's answer lands.
    expect(gates.canPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy)).toBe(false);
    gates.canPlaceAt(HOME_VIKING, FAR.hx, FAR.hy);
    await landed();
    expect(gates.canPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy)).toBe(true);
    expect(gates.canPlaceAt(HOME_VIKING, FAR.hx, FAR.hy)).toBe(true);

    spawnSandboxSettler(sim, ARMED.shortSword, RAIDER.x, RAIDER.y, ENEMY_PLAYER);
    sim.step();
    gates.canPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy);
    gates.canPlaceAt(HOME_VIKING, FAR.hx, FAR.hy);
    await landed();
    expect(gates.canPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy)).toBe(false);
    expect(gates.canPlaceAt(HOME_VIKING, FAR.hx, FAR.hy)).toBe(true);

    for (const e of [...sim.world.query(components.Settler)]) sim.world.destroy(e);
    sim.step();
    gates.canPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy);
    await landed();
    expect(gates.canPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy)).toBe(true);
  });

  it("answers a click on ground no cursor asked about with the sim's verdict as of now", async () => {
    const { sim, gates } = openField();
    spawnSandboxSettler(sim, ARMED.shortSword, RAIDER.x, RAIDER.y, ENEMY_PLAYER);
    sim.step();
    await expect(gates.askPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy)).resolves.toBe(false);
    await expect(gates.askPlaceAt(HOME_VIKING, FAR.hx, FAR.hy)).resolves.toBe(true);
    for (const e of [...sim.world.query(components.Settler)]) sim.world.destroy(e);
    sim.step();
    await expect(gates.askPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy)).resolves.toBe(true);
  });

  it("admits a paper's building beside an enemy soldier but not on him, on the ghost and the click", async () => {
    const { sim, gates } = openField();
    spawnSandboxSettler(sim, ARMED.shortSword, RAIDER.x, RAIDER.y, ENEMY_PLAYER);
    sim.step();
    await expect(gates.askPlaceAt(HOME_VIKING, BESIDE.hx, BESIDE.hy, true)).resolves.toBe(true);
    expect(gates.canPlaceAt(HOME_VIKING, BESIDE.hx, BESIDE.hy, true)).toBe(true);
    const under = cellAnchorNode(RAIDER.x, RAIDER.y);
    await expect(gates.askPlaceAt(HOME_VIKING, under.hx, under.hy, true)).resolves.toBe(false);
    expect(gates.canPlaceAt(HOME_VIKING, under.hx, under.hy, true)).toBe(false);
    await expect(gates.askPlaceAt(HOME_VIKING, BESIDE.hx, BESIDE.hy)).resolves.toBe(false);
  });

  it('asks the ground of the owner an admin house is for, whose own soldier contests nothing', async () => {
    const { sim, gates } = openField();
    spawnSandboxSettler(sim, ARMED.shortSword, RAIDER.x, RAIDER.y, ENEMY_PLAYER);
    sim.step();
    const ask = (owner?: number) => gates.askPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy, false, owner);
    await expect(ask()).resolves.toBe(false);
    await expect(ask(ENEMY_PLAYER)).resolves.toBe(true);
    expect(gates.canPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy, false, ENEMY_PLAYER)).toBe(true);
    expect(gates.canPlaceAt(HOME_VIKING, NEAR.hx, NEAR.hy)).toBe(false);
  });

  it("refuses the seat's own house where none of its people reach", async () => {
    const { gates } = openField(false);
    await expect(gates.askPlaceAt(HOME_VIKING, FAR.hx, FAR.hy)).resolves.toBe(false);
  });

  it("waives only the technology gate for a waived probe, and asks each nation's rule apart", () => {
    const { sim, fog } = openField();
    const gates = createPlacementGates(inlineSessionHost(sim), fog, HUMAN_PLAYER);
    const probe = vi.spyOn(sim, 'placementAnswer');

    gates.canPlaceAt(HOME_VIKING, FAR.hx, FAR.hy);
    gates.canPlaceAt(HOME_VIKING, FAR.hx, FAR.hy, true);
    gates.canPlaceAt(HOME_FRANK, FAR.hx, FAR.hy);

    expect(probe.mock.calls.map(([look, , ask]) => [look, ask?.player, ask?.gated])).toEqual([
      [HOME_VIKING, HUMAN_PLAYER, true],
      [HOME_VIKING, HUMAN_PLAYER, false],
      [HOME_FRANK, HUMAN_PLAYER, true],
    ]);
  });

  it('probes authored closed-gate rows at the hovered wall node', async () => {
    const { sim, gates } = openField();
    const gate = sim.terrain?.landscapes?.types.find((type) => type.wall?.gate?.open === false);
    expect(gate).toBeDefined();
    if (gate === undefined) return;
    const probe = vi.spyOn(sim, 'palisadeGateProbe').mockReturnValue({
      canConvert: false,
      gfxIndex: gate.typeId,
      center: null,
      axis: null,
      remove: [],
      walls: [],
      span: [{ hx: 8, hy: 6 }],
    });

    expect(gates.palisadeGateProbe(8, 6)).toBeNull();
    await landed();
    expect(gates.palisadeGateProbe(8, 6)).toMatchObject({
      gfxIndex: gate.typeId,
      canConvert: false,
      span: [{ hx: 8, hy: 6 }],
    });
    // Every authored orientation is offered in one call, so the probe builds its node index once.
    const orientations = (sim.terrain?.landscapes?.types ?? [])
      .filter((type) => type.wall?.gate?.open === false)
      .map((type) => type.typeId);
    expect(probe).toHaveBeenCalledWith(8, 6, orientations, HUMAN_PLAYER);
  });

  it('leaves a gate span unlit while its centre is fogged', async () => {
    const { sim, gates, fog } = openField();
    vi.spyOn(sim, 'palisadeGateSites').mockReturnValue([
      {
        canConvert: true,
        gfxIndex: 697,
        center: 3 as Entity,
        axis: 0,
        remove: [],
        walls: [1, 2, 3, 4, 5] as Entity[],
        span: [4, 5, 6, 7, 8].map((hx) => ({ hx, hy: 6 })),
      },
    ]);
    const hidden: FogView = {
      player: HUMAN_PLAYER,
      mode: FOG_MODE.CLASSIC,
      cellsWide: MAP_W,
      cellsHigh: MAP_H,
      generation: 1,
      stateAt: () => FOG_STATE.UNEXPLORED,
    };
    fog.setFrame(hidden);
    vi.spyOn(sim, 'fogView').mockReturnValue(hidden);
    gates.palisadeGateSites();
    await landed();
    const sites = gates.palisadeGateSites();
    expect(sites.has(6, 6)).toBe(false);
    expect(sites.highlight).toEqual([]);
  });

  it('draws the overlay from the landed answers and dims the ground the click refuses', async () => {
    const { sim, fog } = openField();
    const host = inlineSessionHost(sim);
    const gates = createPlacementGates(host, fog, HUMAN_PLAYER);
    const overlay = makeOverlayFrameSource(gates.probes, host, { width: MAP_W, height: MAP_H }, HUMAN_PLAYER);
    const camera = { offsetX: 0, offsetY: 0, scale: 1 };
    spawnSandboxSettler(sim, ARMED.shortSword, RAIDER.x, RAIDER.y, ENEMY_PLAYER);
    sim.step();

    expect(overlay(HOME_VIKING, camera, WIDE_SCREEN.width, WIDE_SCREEN.height)).toBeNull();
    await landed();
    const frame = overlay(HOME_VIKING, camera, WIDE_SCREEN.width, WIDE_SCREEN.height);
    if (frame === null) throw new Error('no overlay once the answers landed');
    const blocked = new Set(frame.blocked.map(({ col, row }) => `${col},${row}`));
    for (let row = frame.minRow; row <= frame.maxRow; row++) {
      for (let col = frame.minCol; col <= frame.maxCol; col++) {
        expect(blocked.has(`${col},${row}`)).toBe(!gates.canPlaceAt(HOME_VIKING, col, row));
      }
    }
    // The raider's ground is inside the band and dimmed; the far site is lit.
    expect(blocked.has(`${NEAR.hx},${NEAR.hy}`)).toBe(true);
    expect(blocked.has(`${FAR.hx},${FAR.hy}`)).toBe(false);
  });
});

describe('placement gates - the ship water a held joinery would get', () => {
  /** The top cell rows are the sea the small ship's hull parks on; the joinery sits on the shore. */
  const SEA_ROWS = 4;
  const SHORE = cellAnchorNode(8, 6);

  function shoreSim(): Simulation {
    const terrain = grassTerrain(MAP_W, MAP_H);
    const typeIds = [...terrain.typeIds];
    for (let y = 0; y < SEA_ROWS; y++) {
      for (let x = 0; x < MAP_W; x++) typeIds[y * MAP_W + x] = TERRAIN_IMPASSABLE;
    }
    return new Simulation({
      seed: 1,
      content: resolveWorldContent({ ...terrain, typeIds }, {}),
      map: {
        ...halfCellMapFromCells({ ...terrain, typeIds }),
        landscapes: { types: sandboxPalisadeTypes(), placements: [] },
      },
    });
  }

  function shoreGates(): { sim: Simulation; gates: PlacementGates } {
    const sim = shoreSim();
    const fog = createFogGates();
    fog.setFrame(null);
    return { sim, gates: createPlacementGates(inlineSessionHost(sim), fog, HUMAN_PLAYER) };
  }

  it('answers every anchor of an area from one sim grid, the way the placement colour reads', async () => {
    const { sim, gates } = shoreGates();
    const probe = vi.spyOn(sim, 'shipWaterGrid');
    const beside = cellAnchorNode(9, 6);
    expect(gates.shipWaterAt(JOINERY_VIKING, SHORE.hx, SHORE.hy)).toBeUndefined();
    await landed();
    expect(gates.shipWaterAt(JOINERY_VIKING, SHORE.hx, SHORE.hy)).toBe(true);
    // A neighbouring anchor reads the landed area at once: a dragged cursor asks the sim nothing more.
    expect(gates.shipWaterAt(JOINERY_VIKING, beside.hx, beside.hy)).toBe(true);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe.mock.calls[0]?.[0]).toBe(JOINERY_VIKING);
  });
});
