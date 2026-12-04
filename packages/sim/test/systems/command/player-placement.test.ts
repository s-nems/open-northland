import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, PlayerPlacementRules, playerPlacementTribes } from '../../../src/components/index.js';
import {
  adminCommand,
  aiCommand,
  type Entity,
  exportSaveGame,
  parseCommandEnvelope,
  playerCommand,
  replay,
  restoreSimulation,
  Simulation,
  systems,
} from '../../../src/index.js';
import { nationOf, placing } from '../../fixtures/buildings.js';
import { combatContent } from '../../fixtures/content/combat.js';
import { economyContent } from '../../fixtures/content/economy.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { societyContent } from '../../fixtures/content/societies.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';

const VIKING = 1;
const FRANK = 2;

/** The test content, whose second nation gives a seat a foreign nation's house to be refused. */
function twoNations(): ContentSet {
  return parseContentSet(
    withLooks({ manifest: TEST_MANIFEST, ...economyContent, ...combatContent, ...societyContent }),
  );
}

/** The content the tests' houses resolve in: the one each simulation here runs. */
const content = twoNations();

const placement = { kind: 'placeBuilding', ...placing(content, 1, VIKING), x: 4, y: 4 } as const;
/** A look no row of the content holds. */
const unknownLook = { look: content.buildingLooks.length };

function fresh(): Simulation {
  return new Simulation({ seed: 3, content: twoNations() });
}

function declare(sim: Simulation, tribes: readonly number[]): void {
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: 0, tribes });
}

function buildings(sim: Simulation): Entity[] {
  return [...sim.world.query(Building)];
}

describe('a building only one nation has', () => {
  const HEADQUARTERS = 1;
  /** The test content with the headquarters in the viking set alone. */
  const vikingHeadquarters = parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      ...economyContent,
      ...combatContent,
      ...societyContent,
      buildings: economyContent.buildings.map((b) =>
        b.typeId === HEADQUARTERS ? { ...b, nations: [VIKING] } : b,
      ),
    }),
  );
  const vikingLook = placing(vikingHeadquarters, HEADQUARTERS, VIKING);

  it("is offered to that nation's seat alone and refused to another nation's", () => {
    expect(systems.startableHouses(vikingHeadquarters, VIKING, HEADQUARTERS).map((look) => look.id)).toEqual([
      vikingLook.look,
    ]);
    expect(systems.startableHouses(vikingHeadquarters, FRANK, HEADQUARTERS)).toEqual([]);
    const placedFor = (tribe: number): number => {
      const sim = new Simulation({ seed: 3, content: vikingHeadquarters });
      declare(sim, [tribe]);
      sim.enqueue(playerCommand(0, { kind: 'placeBuilding', ...vikingLook, x: 4, y: 4 }));
      sim.step();
      return buildings(sim).length;
    };
    expect(placedFor(VIKING)).toBe(1);
    expect(placedFor(FRANK)).toBe(0);
  });
});

describe('roster-authorized placement tribes', () => {
  it.each([playerCommand, aiCommand])(
    'refuses undeclared seats for both human and AI envelopes',
    (envelope) => {
      const sim = fresh();
      sim.enqueue(envelope(0, placement));
      sim.step();
      expect(playerPlacementTribes(sim.world, 0)).toBeNull();
      expect(buildings(sim)).toEqual([]);
      expect(sim.commands.log).toHaveLength(1);
    },
  );

  it.each([playerCommand, aiCommand])(
    'admits declared tribes and rejects foreign and unknown ones',
    (envelope) => {
      const sim = fresh();
      declare(sim, [1]);
      sim.enqueue(envelope(0, placement));
      sim.enqueue(envelope(0, { ...placement, ...placing(content, 1, FRANK) }));
      sim.enqueue(envelope(0, { ...placement, ...unknownLook }));
      sim.enqueue(envelope(1, placement));
      sim.step();
      expect(buildings(sim)).toHaveLength(1);
      expect(sim.commands.log).toHaveLength(5);
      expect(sim.checkInvariants()).toEqual([]);
    },
  );

  it('keeps list preference while deduplicating and permits an explicit empty list', () => {
    const sim = fresh();
    declare(sim, [FRANK, VIKING, FRANK]);
    sim.step();
    expect(playerPlacementTribes(sim.world, 0)).toEqual([FRANK, VIKING]);
    declare(sim, []);
    sim.enqueue(playerCommand(0, placement));
    sim.step();
    expect(playerPlacementTribes(sim.world, 0)).toEqual([]);
    expect(buildings(sim)).toEqual([]);
  });

  it('does not partially apply a declaration containing unknown content', () => {
    const sim = fresh();
    declare(sim, [VIKING]);
    declare(sim, [FRANK, 999]);
    sim.step();
    expect(playerPlacementTribes(sim.world, 0)).toEqual([VIKING]);
  });

  it('does not let a seat declare its own permissions', () => {
    expect(() =>
      parseCommandEnvelope({
        v: 2,
        origin: 'player',
        player: 0,
        command: { kind: 'setPlayerPlacementTribes', player: 0, tribes: [1] },
      }),
    ).toThrow(/may not issue/);
  });

  it('preserves trusted mixed-tribe map placements independently of seat permissions', () => {
    const sim = fresh();
    declare(sim, []);
    // A map's authored house is forced past the seat's unlocks, as the map loader places it.
    sim.enqueueSetup({ ...placement, owner: 0, force: true });
    sim.enqueue(adminCommand({ ...placement, ...placing(content, 1, FRANK), owner: 0, force: true }));
    sim.step();
    expect(buildings(sim).map((entity) => nationOf(sim.content, sim.world.get(entity, Building)))).toEqual([
      VIKING,
      FRANK,
    ]);
  });

  it('saves and restores permissions; a legacy world remains undeclared and cannot place', () => {
    const legacy = fresh();
    const resumedLegacy = restoreSimulation(exportSaveGame(legacy), { content: legacy.content });
    expect(playerPlacementTribes(resumedLegacy.world, 0)).toBeNull();
    resumedLegacy.enqueue(playerCommand(0, placement));
    resumedLegacy.step();
    expect(buildings(resumedLegacy)).toEqual([]);

    const live = fresh();
    declare(live, [1]);
    live.step();
    const restored = restoreSimulation(exportSaveGame(live), { content: live.content });
    expect(playerPlacementTribes(restored.world, 0)).toEqual([1]);
    for (const sim of [live, restored]) {
      sim.enqueue(playerCommand(0, placement));
      sim.step();
    }
    expect(restored.hashState()).toBe(live.hashState());
    expect(buildings(restored)).toHaveLength(1);
  });

  it('rejects malformed or unknown tribe rules restored from a save', () => {
    const sim = fresh();
    declare(sim, [1]);
    sim.step();
    const carrier = sim.world.lowestEntityWith(PlayerPlacementRules);
    if (carrier === null) throw new Error('missing permission carrier');
    sim.world.mut(carrier, PlayerPlacementRules).tribes.set(0, [999]);
    expect(() => restoreSimulation(exportSaveGame(sim), { content: sim.content })).toThrow(
      /PlayerPlacementRules tribes/,
    );
  });

  it('replays roster setup and produces identical digests on independently built clients', () => {
    const a = fresh();
    const b = fresh();
    for (const sim of [a, b]) {
      sim.setSyncDigest(true);
      declare(sim, [1]);
      sim.enqueue(playerCommand(0, placement));
      sim.enqueue(aiCommand(0, { ...placement, ...unknownLook }));
      sim.step();
    }
    expect(a.hashState()).toBe(b.hashState());
    expect(a.syncDigest()).toEqual(b.syncDigest());
    const replayed = replay({ content: a.content, seed: 3, log: a.commands.log, untilTick: 1 });
    expect(replayed.hashState()).toBe(a.hashState());
  });
});
