import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { BUILDING_WAREHOUSE_00 } from '@open-northland/content/catalog/ids/index';
import { components, type Entity, playerCommand, type Simulation } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  ARMED,
  placeBuiltSandboxBuilding,
  spawnSettlerDirect,
} from '@open-northland/world/game/sandbox/index';
import { goodBySlug } from '../sandbox-queries.js';
import type { SceneDefinition } from '../types.js';

/**
 * Store sharing: two allies each open a storehouse to the other. Your soldier takes mead out of the
 * ally's storehouse and the ally's soldier a healing potion out of yours, while a third storehouse you
 * keep to yourself stays untouched. Select your western storehouse and press the chip on its Storage
 * title for the allies, six of them, and rest the cursor on the ally's storehouse for the shelves it
 * shows you.
 */

const MAP_W = 34;
const MAP_H = 14;
const ALLY_PLAYER = 1;
const SHARED_AT = { x: 7, y: 7 } as const;
/** The viewer's storehouse nearest the ally's soldier, never opened. */
const PRIVATE_AT = { x: 17, y: 3 } as const;
const ALLY_STORE_AT = { x: 26, y: 7 } as const;
const HUMAN_SOLDIER_AT = { x: 21, y: 10 } as const;
const ALLY_SOLDIER_AT = { x: 12, y: 10 } as const;
/** Further allies, each a soldier on the southern edge, so the storehouse's list of allies scrolls. */
const MORE_ALLIES = [2, 3, 4, 5, 6] as const;
const MORE_ALLIES_ROW = 13;
const MORE_ALLIES_FIRST_X = 4;
const MORE_ALLIES_STEP = 5;
const MISC_SLOT = 0;
const STOCKED = 6;
const RUN_TICKS = 1500;

const { Equipment, Owner, setStockAmount, Stockpile } = components;

interface SceneStores {
  readonly shared: Entity;
  readonly kept: Entity;
  readonly allied: Entity;
}

function storehouse(sim: Simulation, at: { x: number; y: number }, owner: number, slug: string): Entity {
  const store = placeBuiltSandboxBuilding(sim, BUILDING_WAREHOUSE_00, at.x, at.y);
  sim.world.add(store, Owner, { player: owner });
  setStockAmount(sim.world, store, goodBySlug(sim, slug), STOCKED);
  return store;
}

function build(sim: Simulation): void {
  const shared = storehouse(sim, SHARED_AT, HUMAN_PLAYER, 'potion_heal_big');
  storehouse(sim, PRIVATE_AT, HUMAN_PLAYER, 'potion_heal_big');
  const allied = storehouse(sim, ALLY_STORE_AT, ALLY_PLAYER, 'mead');
  const own = spawnSettlerDirect(sim, ARMED.shortSword, HUMAN_SOLDIER_AT.x, HUMAN_SOLDIER_AT.y, HUMAN_PLAYER);
  const ally = spawnSettlerDirect(sim, ARMED.shortSword, ALLY_SOLDIER_AT.x, ALLY_SOLDIER_AT.y, ALLY_PLAYER);

  MORE_ALLIES.forEach((player, index) => {
    const x = MORE_ALLIES_FIRST_X + index * MORE_ALLIES_STEP;
    spawnSettlerDirect(sim, ARMED.shortSword, x, MORE_ALLIES_ROW, player);
  });
  // Everyone is everyone's friend: seats that never met a stance stand as enemies and would fight.
  const seats = [HUMAN_PLAYER, ALLY_PLAYER, ...MORE_ALLIES];
  for (const from of seats) {
    for (const to of seats) {
      if (from !== to) sim.enqueueSetup({ kind: 'setDiplomacy', from, to, state: 'friend' });
    }
  }
  sim.enqueue(
    playerCommand(HUMAN_PLAYER, {
      kind: 'setStoreSharing',
      player: HUMAN_PLAYER,
      building: shared,
      other: ALLY_PLAYER,
      shared: true,
    }),
  );
  sim.enqueue(
    playerCommand(ALLY_PLAYER, {
      kind: 'setStoreSharing',
      player: ALLY_PLAYER,
      building: allied,
      other: HUMAN_PLAYER,
      shared: true,
    }),
  );
  const equip = (entity: Entity, slug: string) =>
    ({ kind: 'equipGood', entity, group: 'misc', slot: MISC_SLOT, goodType: goodBySlug(sim, slug) }) as const;
  sim.enqueue(playerCommand(HUMAN_PLAYER, equip(own, 'mead')));
  sim.enqueue(playerCommand(ALLY_PLAYER, equip(ally, 'potion_heal_big')));
}

/** The scene's storehouses, told apart by owner and by the western one being the shared one. */
function storesOf(sim: Simulation): SceneStores | null {
  let shared: Entity | undefined;
  let kept: Entity | undefined;
  let allied: Entity | undefined;
  for (const e of sim.world.query(Stockpile, Owner)) {
    if (sim.world.get(e, Owner).player === ALLY_PLAYER) allied = e;
    else if (components.storeSharedWith(sim.world, e) !== 0) shared = e;
    else kept = e;
  }
  return shared === undefined || kept === undefined || allied === undefined ? null : { shared, kept, allied };
}

function unitsIn(sim: Simulation, store: Entity, slug: string): number {
  return sim.world.get(store, Stockpile).amounts.get(goodBySlug(sim, slug)) ?? 0;
}

/** Whether a soldier of `owner` carries `slug` in its bag. */
function carries(sim: Simulation, owner: number, slug: string): boolean {
  const goodType = goodBySlug(sim, slug);
  for (const e of sim.world.query(Equipment, Owner)) {
    if (sim.world.get(e, Owner).player !== owner) continue;
    if (sim.world.get(e, Equipment).misc.some((slot) => slot?.goodType === goodType)) return true;
  }
  return false;
}

export const storeSharingScene: SceneDefinition = {
  id: 'store-sharing',
  seed: 27,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  runTicks: RUN_TICKS,
  initialZoom: 0.8,
  needs: false,
  progression: false,
  checks: [
    {
      label: "your soldier took mead out of the ally's shared storehouse",
      predicate: (sim) => {
        const stores = storesOf(sim);
        return (
          stores !== null &&
          carries(sim, HUMAN_PLAYER, 'mead') &&
          unitsIn(sim, stores.allied, 'mead') === STOCKED - 1
        );
      },
    },
    {
      label: "the ally's soldier took a potion out of your shared storehouse, not the one you keep",
      predicate: (sim) => {
        const stores = storesOf(sim);
        return (
          stores !== null &&
          carries(sim, ALLY_PLAYER, 'potion_heal_big') &&
          unitsIn(sim, stores.shared, 'potion_heal_big') === STOCKED - 1 &&
          unitsIn(sim, stores.kept, 'potion_heal_big') === STOCKED
        );
      },
    },
  ],
};
