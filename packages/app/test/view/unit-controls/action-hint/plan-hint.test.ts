import {
  BUILDING_BARRACKS,
  BUILDING_HOME_00,
  BUILDING_WATCHTOWER,
  GOOD_BOW_SHORT,
  GOOD_SWORD_SHORT,
  VEHICLE_HANDCART,
  VEHICLE_SHIP_SMALL,
} from '@open-northland/content/catalog/ids/index';
import { JOB_IDLE, JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import { ONE, systems } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { fixedViewerSeat } from '@open-northland/world/game/viewer-seat';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../../world/test/support/snapshot.js';
import {
  type HintAnswers,
  type PlanHint,
  planHint,
} from '../../../../src/view/unit-controls/action-hint/plan-hint.js';
import type { DockLanding, RightClickHit } from '../../../../src/view/unit-controls/right-click/context.js';

/** The label names what the click's own plan does: its largest order, the trade a post gives, or the
 *  refusal the sim would answer with. */

const CONTENT = sandboxContent();
const buildingType = (slug: string): number => {
  const row = CONTENT.buildings.find((b) => b.id === slug);
  if (row === undefined) throw new Error(`the sandbox has no ${slug}`);
  return row.typeId;
};
/** One smith's post, one carrier's and two collectors'. */
const SMITHY = buildingType('work_smithy_00');
const SMITH_JOB = 1013;
const CARRIER_JOB = 24;
/** Only a gatherer's post, which takes no settler outside that trade. */
const GATHERERS_ONLY = buildingType('work_joinery_00');
/** A home for one family. */
const HUT = BUILDING_HOME_00;
const TRADER_JOB = 25;
const SCHOOL = ((): number => {
  const school = CONTENT.buildings.find((row) => systems.isSchoolType(row));
  if (school === undefined) throw new Error('the sandbox has no school');
  return school.typeId;
})();

const BUILDING = 100;
const CART = 200;
const SHIP = 201;
const SECOND_CART = 202;
const STAFF = 300;
const TILE = { col: 6, row: 8 };

const settler = (id: number, jobType: number, extra: Record<string, unknown> = {}): Ent => ({
  id,
  components: {
    Settler: { jobType },
    Owner: { player: HUMAN_PLAYER },
    Position: { x: ONE, y: ONE },
    ...extra,
  },
});

const house = (type: number): Ent => ({
  id: BUILDING,
  components: {
    Building: { buildingType: type, built: ONE, level: 0 },
    Owner: { player: HUMAN_PLAYER },
    Position: { x: 4 * ONE, y: 4 * ONE },
  },
});

const vehicle = (
  id: number,
  vehicleType: number,
  passengers: unknown[] = [],
  hauler: number | null = null,
): Ent => ({
  id,
  components: {
    Vehicle: { vehicleType, tribe: 1, moored: false, passengers, vehicles: [], carrier: null, hauler },
    Owner: { player: HUMAN_PLAYER },
    Position: { x: 2 * ONE, y: 2 * ONE },
  },
});

const GROUND: RightClickHit = {
  ownSettler: null,
  ownVehicle: null,
  ownBuilding: null,
  site: null,
  building: null,
  enemy: null,
  enemySettler: null,
  wildlife: null,
  claimableLivestock: null,
  creature: null,
  chest: null,
  pile: null,
  resource: null,
  tile: TILE,
};
const ON_BUILDING: Partial<RightClickHit> = { ownBuilding: BUILDING, building: BUILDING };

const UNANSWERED: HintAnswers = {
  tradeHouseAttach: () => undefined,
  vehicleAttach: () => undefined,
  tradeShipPin: () => undefined,
  jobChoice: () => undefined,
  docks: () => false,
};

function hintOf(
  entities: readonly Ent[],
  selected: readonly number[],
  hit: Partial<RightClickHit> = {},
  answers: Partial<HintAnswers> = {},
  landing: DockLanding = 'none',
  usesHeap = false,
): PlanHint | null {
  const snapshot = snapshotOf(entities);
  const settlers = selected
    .filter((ref) => entities.find((e) => e.id === ref)?.components.Settler !== undefined)
    .map((ref) => ({ ref, x: 0, y: 0 }));
  return planHint(
    {
      snapshot,
      content: CONTENT,
      viewer: fixedViewerSeat(HUMAN_PLAYER),
      asks: { tradeHouse: true, equip: true, mooring: true, attach: true, formation: true, pinShip: true },
      answers: { ...UNANSWERED, ...answers },
    },
    {
      hit: { ...GROUND, ...hit },
      doorMarker: null,
      markerSettler: null,
      selected: new Set(selected),
      settlers,
      mods: { queued: false, landing, usesHeap },
      workFlag: false,
    },
  );
}

const action = (verb: string, job: number | null = null) => ({ tone: 'action', action: verb, job });

describe('the right-click hint', () => {
  it('names the order most of the selection takes, the settlers first on a tie', () => {
    const walkers = [settler(1, JOB_IDLE), settler(2, JOB_IDLE)];
    const cart = vehicle(CART, VEHICLE_HANDCART);
    expect(hintOf([...walkers, cart], [1, 2, CART])).toMatchObject(action('walk'));
    expect(hintOf([walkers[0] as Ent, cart], [1, CART])).toMatchObject(action('walk'));
    expect(hintOf([cart], [CART])).toMatchObject(action('drive'));
  });

  it('names the trade a post gives only when every seated worker is known to take the same one', () => {
    const idle = [settler(1, JOB_IDLE), settler(2, JOB_IDLE)];
    const smithy = house(SMITHY);
    const mayChoose = { jobChoice: () => true };
    expect(hintOf([idle[0] as Ent, smithy], [1], ON_BUILDING, mayChoose)).toMatchObject(
      action('work', SMITH_JOB),
    );
    // Unanswered, the trade stays unnamed.
    expect(hintOf([idle[0] as Ent, smithy], [1], ON_BUILDING)).toMatchObject(action('work', null));
    // One smith's post: the second man becomes the carrier.
    expect(hintOf([...idle, smithy], [1, 2], ON_BUILDING, mayChoose)).toMatchObject(action('work', null));
    // A kept trade is named too, and so is the one everyone already posted here holds.
    expect(hintOf([settler(1, SMITH_JOB), smithy], [1], ON_BUILDING)).toMatchObject(
      action('work', SMITH_JOB),
    );
    expect(hintOf([settler(1, CARRIER_JOB), smithy], [1], ON_BUILDING)).toMatchObject(
      action('work', CARRIER_JOB),
    );
    const posted = settler(1, SMITH_JOB, { JobAssignment: { workplace: BUILDING } });
    expect(hintOf([posted, smithy], [1], ON_BUILDING)).toMatchObject(action('work', SMITH_JOB));
  });

  it('refuses a full post, a full home and a post or building nobody selected may take', () => {
    const staff = [
      settler(STAFF, SMITH_JOB, { JobAssignment: { workplace: BUILDING } }),
      settler(STAFF + 1, CARRIER_JOB, { JobAssignment: { workplace: BUILDING } }),
    ];
    const noPlace = { tone: 'refusal', refusal: 'noFreePlaces' };
    expect(hintOf([settler(1, JOB_IDLE), ...staff, house(SMITHY)], [1], ON_BUILDING)).toEqual(noPlace);
    // The carrier's post is taken and the smith's trade is refused to this man.
    const carrierOnly = [settler(1, JOB_IDLE), staff[1] as Ent, house(SMITHY)];
    expect(hintOf(carrierOnly, [1], ON_BUILDING, { jobChoice: () => false })).toEqual(noPlace);
    expect(hintOf(carrierOnly, [1], ON_BUILDING)).toMatchObject(action('work', null));
    const family = settler(STAFF, JOB_IDLE, { Residence: { home: BUILDING } });
    expect(hintOf([settler(1, JOB_IDLE), family, house(HUT)], [1], ON_BUILDING)).toEqual(noPlace);
    expect(hintOf([settler(1, JOB_IDLE), house(HUT)], [1], ON_BUILDING)).toMatchObject(action('live'));
    const cannot = { tone: 'refusal', refusal: 'cannotWorkHere' };
    expect(hintOf([settler(1, JOB_IDLE), house(GATHERERS_ONLY)], [1], ON_BUILDING)).toEqual(cannot);
    // A woman takes no post.
    const woman = settler(1, JOB_IDLE, { Female: { female: true } });
    expect(hintOf([woman, house(SMITHY)], [1], ON_BUILDING)).toEqual(cannot);
    // A soldier at a barracks with no coin is refused the training there.
    const soldier = settler(1, JOB_SOLDIER, { Settler: { tribe: 1, jobType: JOB_SOLDIER } });
    expect(hintOf([soldier, house(BUILDING_BARRACKS)], [1], ON_BUILDING)).toEqual({
      tone: 'refusal',
      refusal: 'cannotTrainHere',
    });
  });

  it('sends archers into a tower with a free post of their bow, and refuses a full one or other soldiers', () => {
    /** A soldier of the primary tribe holding `weapon`, played as the class it arms. */
    const armed = (id: number, weapon: number, extra: Record<string, unknown> = {}): Ent =>
      settler(id, JOB_SOLDIER, {
        Settler: { tribe: PRIMARY_TRIBE, jobType: JOB_SOLDIER },
        Equipment: { weapon: { goodType: weapon, degreeOfUse: 0 } },
        ...extra,
      });
    const tower = house(BUILDING_WATCHTOWER);
    const work = { tone: 'action', action: 'work' };
    expect(hintOf([armed(1, GOOD_BOW_SHORT), tower], [1], ON_BUILDING)).toMatchObject(work);
    // A swordsman takes no post there; beside an archer he leaves the archer's order standing.
    expect(
      hintOf([armed(1, GOOD_BOW_SHORT), armed(2, GOOD_SWORD_SHORT), tower], [1, 2], ON_BUILDING),
    ).toMatchObject(work);
    expect(hintOf([armed(2, GOOD_SWORD_SHORT), tower], [2], ON_BUILDING)).toEqual({
      tone: 'refusal',
      refusal: 'cannotWorkHere',
    });
    // Every short-bow post manned: the next short bow is refused.
    const garrison = [STAFF, STAFF + 1, STAFF + 2].map((id) =>
      armed(id, GOOD_BOW_SHORT, { JobAssignment: { workplace: BUILDING } }),
    );
    expect(hintOf([armed(1, GOOD_BOW_SHORT), ...garrison, tower], [1], ON_BUILDING)).toEqual({
      tone: 'refusal',
      refusal: 'noFreePlaces',
    });
  });

  it('names the pin of a free ship until the sim refuses it, then what the click does instead', () => {
    const trader = settler(1, TRADER_JOB);
    const ship = vehicle(SHIP, VEHICLE_SHIP_SMALL, [null]);
    const onShip = { ownVehicle: SHIP };
    expect(hintOf([trader, ship], [1], onShip)).toMatchObject(action('pinShip'));
    expect(hintOf([trader, ship], [1], onShip, { tradeShipPin: () => true })).toMatchObject(
      action('pinShip'),
    );
    expect(hintOf([trader, ship], [1], onShip, { tradeShipPin: () => false })).toMatchObject(action('board'));
  });

  it('leaves carts whose trader takes the house standing, and drives them once every rider was refused', () => {
    const trader: Ent = {
      id: 1,
      components: { Settler: { jobType: TRADER_JOB }, Owner: { player: HUMAN_PLAYER } },
    };
    const foreign = { ...house(SMITHY), components: { ...house(SMITHY).components, Owner: { player: 9 } } };
    const carts = [vehicle(CART, VEHICLE_HANDCART, [{ entity: 1 }]), vehicle(SECOND_CART, VEHICLE_HANDCART)];
    const world = [trader, foreign, ...carts];
    const onHouse = { building: BUILDING };
    expect(hintOf(world, [CART, SECOND_CART], onHouse)).toMatchObject(action('addToRoute'));
    expect(hintOf(world, [CART, SECOND_CART], onHouse, { tradeHouseAttach: () => false })).toMatchObject(
      action('drive'),
    );
  });

  it('offers a school only to those who may learn there', () => {
    expect(hintOf([settler(1, JOB_IDLE), house(SCHOOL)], [1], ON_BUILDING)).toMatchObject(action('learn'));
    const woman = settler(1, JOB_IDLE, { Female: { female: true } });
    expect(hintOf([woman, house(SCHOOL)], [1], ON_BUILDING)).toEqual({
      tone: 'refusal',
      refusal: 'cannotWorkHere',
    });
  });
});
