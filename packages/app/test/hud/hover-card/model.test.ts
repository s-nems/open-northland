import {
  BUILDING_JOINERY,
  BUILDING_WAREHOUSE_00,
  GOOD_GOLD,
  GOOD_MUD,
  GOOD_MUSHROOM,
  GOOD_STONE,
  GOOD_WOOD,
} from '@open-northland/content/catalog/ids/index';
import { JOB_COLLECTOR } from '@open-northland/content/catalog/jobs';
import { playerSwatchHex } from '@open-northland/content/catalog/roster';
import { ONE } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import {
  fixedViewerSeat,
  switchableViewerSeat,
  type ViewerSeat,
} from '@open-northland/world/game/viewer-seat';
import { describe, expect, it } from 'vitest';
import { type BuildingHoverContext, buildingHoverModel } from '../../../src/hud/hover-card/building.js';
import { palisadeHoverModel } from '../../../src/hud/hover-card/palisade.js';
import { type SettlerHoverContext, settlerHoverModel } from '../../../src/hud/hover-card/settler.js';
import { buildingEntity, sandboxCtx, snapshotOf } from '../../support/sandbox.js';

/** A store holding these amounts, as the snapshot carries them. */
function stockpile(amounts: readonly (readonly [number, number])[]): Record<string, unknown> {
  return { Stockpile: { amounts: amounts.map(([goodType, amount]) => [goodType, amount]) } };
}

/** Another seat than the viewer's. */
const OTHER_PLAYER = HUMAN_PLAYER + 1;

/** The card's content, read by the human seat unless another viewer is given, at war with everyone. */
function hoverCtx(
  viewer: ViewerSeat = fixedViewerSeat(HUMAN_PLAYER),
): BuildingHoverContext & SettlerHoverContext {
  return { ...sandboxCtx(), viewer, diplomacyStance: () => 'enemy' };
}

describe('building hover card model', () => {
  it("shows another seat's building by its owner and health, keeping its store and bill to the owner", () => {
    const ctx = hoverCtx();
    const foreign = { Owner: { player: OTHER_PLAYER }, Health: { hitpoints: 30, max: 120 } };
    const snapshot = snapshotOf([
      buildingEntity(6, BUILDING_WAREHOUSE_00, {
        components: { ...foreign, ...stockpile([[GOOD_WOOD, 4]]) },
      }),
      buildingEntity(7, BUILDING_JOINERY, {
        built: ONE / 2,
        components: { ...foreign, UnderConstruction: { labor: 0 }, ...stockpile([[GOOD_WOOD, 2]]) },
      }),
    ]);

    const store = buildingHoverModel(snapshot, 6, ctx);
    const site = buildingHoverModel(snapshot, 7, ctx);

    expect(store?.rows).toEqual([]);
    expect(store?.owner).toEqual({
      player: OTHER_PLAYER,
      stance: 'enemy',
      colour: playerSwatchHex(OTHER_PLAYER),
    });
    expect(store?.health).toEqual({ label: 'Zdrowie', pct: 25, hover: '30/120' });
    expect(site?.rows).toEqual([]);
    expect(site?.state).toEqual({ kind: 'construction', pct: 50 });
  });

  it('lists the own store beside its health, and every store on the whole map', () => {
    const snapshot = snapshotOf([
      buildingEntity(8, BUILDING_WAREHOUSE_00, {
        components: { Health: { hitpoints: 30, max: 120 }, ...stockpile([[GOOD_WOOD, 4]]) },
      }),
      buildingEntity(9, BUILDING_WAREHOUSE_00, {
        components: {
          Owner: { player: OTHER_PLAYER },
          Health: { hitpoints: 60, max: 120 },
          ...stockpile([[GOOD_STONE, 1]]),
        },
      }),
    ]);

    const own = buildingHoverModel(snapshot, 8, hoverCtx());
    const watched = buildingHoverModel(snapshot, 9, hoverCtx(switchableViewerSeat(null)));

    expect(own?.owner).toBeNull();
    expect(own?.health).toEqual({ label: 'Zdrowie', pct: 25, hover: '30/120' });
    expect(own?.rows).toEqual([{ goodId: 'wood', label: 'Drewno', amount: 4 }]);
    expect(watched?.owner).toBeNull();
    expect(watched?.health).toEqual({ label: 'Zdrowie', pct: 50, hover: '60/120' });
    expect(watched?.rows).toEqual([{ goodId: 'stone', label: 'Kamień', amount: 1 }]);
  });

  it('lists the store of a storehouse its owner opened to the viewer, and of no other player', () => {
    const shared = { Owner: { player: OTHER_PLAYER }, ...stockpile([[GOOD_WOOD, 4]]) };
    const snapshot = snapshotOf([
      buildingEntity(6, BUILDING_WAREHOUSE_00, {
        components: { ...shared, StoreSharing: { by: OTHER_PLAYER, players: 1 << HUMAN_PLAYER } },
      }),
      buildingEntity(7, BUILDING_WAREHOUSE_00, {
        components: { ...shared, StoreSharing: { by: OTHER_PLAYER, players: 1 << (OTHER_PLAYER + 1) } },
      }),
    ]);

    const open = buildingHoverModel(snapshot, 6, hoverCtx());

    expect(open?.owner?.sharesStore).toBe(true);
    expect(open?.rows.map((row) => row.amount)).toEqual([4]);
    expect(buildingHoverModel(snapshot, 7, hoverCtx())?.rows).toEqual([]);
  });

  it("lists the store of an ownerless building, which is nobody else's", () => {
    const ownerless = buildingEntity(10, BUILDING_WAREHOUSE_00, { components: stockpile([[GOOD_WOOD, 3]]) });
    const { Owner: _owner, ...components } = ownerless.components;
    const snapshot = snapshotOf([{ ...ownerless, components }]);

    const model = buildingHoverModel(snapshot, 10, hoverCtx());

    expect(model?.owner).toBeNull();
    expect(model?.rows).toEqual([{ goodId: 'wood', label: 'Drewno', amount: 3 }]);
  });

  it("follows a spectator's seat switch: another seat's store hides, the watched seat's shows", () => {
    const viewer = switchableViewerSeat(OTHER_PLAYER);
    const snapshot = snapshotOf([
      buildingEntity(11, BUILDING_WAREHOUSE_00, { components: stockpile([[GOOD_WOOD, 2]]) }),
    ]);

    const watchingOther = buildingHoverModel(snapshot, 11, hoverCtx(viewer));
    viewer.watch(HUMAN_PLAYER);
    const watchingOwner = buildingHoverModel(snapshot, 11, hoverCtx(viewer));

    expect(watchingOther?.rows).toEqual([]);
    expect(watchingOwner?.rows).toEqual([{ goodId: 'wood', label: 'Drewno', amount: 2 }]);
  });
});

/** A person as the snapshot carries one: the `Settler` + `Person` preamble a name and a trade hang off. */
function settlerEntity(id: number, jobType: number, components: Record<string, unknown> = {}) {
  return {
    id,
    components: {
      Settler: { jobType, tribe: PRIMARY_TRIBE },
      Person: { person: true },
      NameIdentity: { pool: 'viking-male', name: 'Erik' },
      Owner: { player: HUMAN_PLAYER },
      ...components,
    },
  };
}

describe('settler hover card model', () => {
  it("names the goods the own worker is set to make, or everything, and nothing for another seat's", () => {
    const ctx = hoverCtx();
    const stopped = [GOOD_WOOD, GOOD_STONE, GOOD_MUD, GOOD_GOLD, GOOD_MUSHROOM].map((good) => [good, 0]);
    const narrowed = {
      WorkFlag: { flag: 9, radius: 24 },
      ProductionCounters: { counters: stopped, cursor: 0 },
    };
    const snapshot = snapshotOf([
      settlerEntity(6, JOB_COLLECTOR, narrowed),
      settlerEntity(7, JOB_COLLECTOR, { WorkFlag: { flag: 9, radius: 24 } }),
      settlerEntity(8, JOB_COLLECTOR, { ...narrowed, Owner: { player: OTHER_PLAYER } }),
    ]);

    expect(settlerHoverModel(snapshot, 6, ctx)?.products).toBe('Żelazo');
    expect(settlerHoverModel(snapshot, 7, ctx)?.products).toBe('wszystko');
    expect(settlerHoverModel(snapshot, 8, ctx)?.products).toBeNull();
  });
});

describe('palisade hover card model', () => {
  /** A finished wall or gate of `owner` at `hitpoints` of `max`. */
  function wall(
    id: number,
    owner: number,
    hitpoints: number,
    max: number,
    extra: Readonly<Record<string, unknown>> = {},
  ) {
    return {
      id,
      components: {
        Palisade: { gfxIndex: 0, tribe: PRIMARY_TRIBE, built: ONE, gate: null },
        Health: { hitpoints, max },
        Owner: { player: owner },
        ...extra,
      },
    };
  }

  it("opens no card over the viewer's own wall, and every card for the whole map", () => {
    const snapshot = snapshotOf([wall(1, HUMAN_PLAYER, 150, 150)]);

    expect(palisadeHoverModel(snapshot, 1, hoverCtx())).toBeNull();
    expect(palisadeHoverModel(snapshot, 1, hoverCtx(switchableViewerSeat(null)))?.title).toBe('Palisada');
  });
});
