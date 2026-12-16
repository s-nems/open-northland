import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { JOB_BUILDER, JOB_CIVILIST, JOB_SOLDIER } from '@open-northland/content/catalog/jobs';
import { MISSION_BEHAVIOUR } from '@open-northland/data';
import {
  type Command,
  cellAnchorNode,
  components,
  type Entity,
  fx,
  type Simulation,
  systems,
  type WorldSnapshot,
} from '@open-northland/sim';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  ARMED,
  CIVILIAN,
  type SandboxPerson,
  spawnSettlerAtNode,
} from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition, StageOrder } from '../types.js';

const { Armor, FROST_FULL, Health, Position, Stance, frostAt, isFrozen, writeEquipSlot } = components;
const ROW_JOBS = [JOB_CIVILIST, CIVILIAN.woman, JOB_BUILDER, ARMED.shortSword, ARMED.shortBow];
const FROZEN_IN_ROW = ROW_JOBS.indexOf(ARMED.shortSword);
const ROW_Y = 6;
const ROW_X = 4;
const ROW_STEP = 2;
const DUEL = { x: 5, y: 10 };
const FATAL = { x: 10, y: 10 };
const VIEW = { focus: { x: 43, y: 22 }, zoom: 0.65 };
const BODIES_VIEW = { focus: { x: 8, y: 8 }, zoom: 1.5 };
const ENDURANCE = 1_000_000;
const CHILL_STEP = FROST_FULL / 4;
const HALF_FROST = FROST_FULL / 2;
const RUN_TICKS = 90;
/** Two walkers set off side by side along the map's foot, one of them heavy with frost. */
const WALK = { fromX: 2, toX: 14, y: 13, besideY: 14 };
const HEAVY_FROST = FROST_FULL - CHILL_STEP / 2;

interface SquadMemberSpec {
  readonly person: SandboxPerson;
  readonly armor?: string;
  readonly rightAmulet?: string;
  readonly dx: number;
  readonly dy: number;
}

interface SkirmishSpec {
  readonly x: number;
  readonly y: number;
  readonly gap: number;
  readonly rightAmulet: string;
  readonly members: readonly SquadMemberSpec[];
}

const SKIRMISHES: readonly SkirmishSpec[] = [
  // Frost Amulet vs Strength Amulet (long swords + chain)
  {
    x: 28,
    y: 8,
    gap: 5,
    rightAmulet: 'amulet_strength',
    members: [
      { person: ARMED.longSword, armor: 'armor_chain', dx: 0, dy: 0 },
      { person: ARMED.longSword, armor: 'armor_chain', dx: 0, dy: 1 },
      { person: ARMED.longSword, armor: 'armor_chain', dx: 0, dy: 2 },
      { person: ARMED.longSword, armor: 'armor_chain', dx: 0, dy: 3 },
      { person: ARMED.longSword, armor: 'armor_chain', dx: 0, dy: 4 },
    ],
  },
  // Frost Amulet vs Defense Amulet (long swords + plate)
  {
    x: 54,
    y: 8,
    gap: 5,
    rightAmulet: 'amulet_defense',
    members: [
      { person: ARMED.longSword, armor: 'armor_plate', dx: 0, dy: 0 },
      { person: ARMED.longSword, armor: 'armor_plate', dx: 0, dy: 1 },
      { person: ARMED.longSword, armor: 'armor_plate', dx: 0, dy: 2 },
      { person: ARMED.longSword, armor: 'armor_plate', dx: 0, dy: 3 },
      { person: ARMED.longSword, armor: 'armor_plate', dx: 0, dy: 4 },
    ],
  },
  // Frost Amulet vs Precision/Crit Amulet (iron spears + chain)
  {
    x: 28,
    y: 28,
    gap: 5,
    rightAmulet: 'amulet_crithit',
    members: [
      { person: ARMED.ironSpear, armor: 'armor_chain', dx: 0, dy: 0 },
      { person: ARMED.ironSpear, armor: 'armor_chain', dx: 0, dy: 1 },
      { person: ARMED.ironSpear, armor: 'armor_chain', dx: 0, dy: 2 },
      { person: ARMED.ironSpear, armor: 'armor_chain', dx: 0, dy: 3 },
      { person: ARMED.ironSpear, armor: 'armor_chain', dx: 0, dy: 4 },
    ],
  },
  // Combined arms: Frost Amulet vs Defense frontline + Strength archers
  {
    x: 54,
    y: 28,
    gap: 6,
    rightAmulet: 'amulet_strength',
    members: [
      { person: ARMED.shortSword, armor: 'armor_chain', rightAmulet: 'amulet_defense', dx: 1, dy: 0 },
      { person: ARMED.shortSword, armor: 'armor_chain', rightAmulet: 'amulet_defense', dx: 1, dy: 2 },
      { person: ARMED.shortSword, armor: 'armor_chain', rightAmulet: 'amulet_defense', dx: 1, dy: 4 },
      { person: ARMED.longBow, armor: 'armor_leather', rightAmulet: 'amulet_strength', dx: 0, dy: 0 },
      { person: ARMED.longBow, armor: 'armor_leather', rightAmulet: 'amulet_strength', dx: 0, dy: 2 },
      { person: ARMED.longBow, armor: 'armor_leather', rightAmulet: 'amulet_strength', dx: 0, dy: 4 },
    ],
  },
];

/** Two parallel chase lanes: a frost short-swordsman vs a plain one pursuing retreating longbowmen. */
const CHASE_LANES = [
  { y: 48, chaserAmulet: 'amulet_frost' as const },
  { y: 54, chaserAmulet: undefined },
] as const;
const CHASE = { chaserX: 20, archerX: 21, retreatX: 68 } as const;

function equipSkirmishUnit(
  sim: Simulation,
  entity: Entity,
  armorSlug: string | undefined,
  amuletSlug: string | undefined,
): void {
  if (armorSlug !== undefined) {
    const armorGood = sim.content.goods.find((g) => g.id === armorSlug);
    if (armorGood !== undefined) {
      writeEquipSlot(sim.world, entity, 'armor', 0, {
        goodType: armorGood.typeId,
        degreeOfUse: fx.fromInt(0),
      });
      const armorDef = sim.content.armor.find((a) => a.goodType === armorGood.typeId);
      if (armorDef !== undefined) sim.world.add(entity, Armor, { armorClass: armorDef.materialType });
    }
  }
  if (amuletSlug !== undefined) {
    const amulet = sim.content.goods.find((g) => g.id === amuletSlug);
    if (amulet !== undefined) {
      writeEquipSlot(sim.world, entity, 'misc', 0, { goodType: amulet.typeId, degreeOfUse: fx.fromInt(0) });
    }
  }
}

function spawnSkirmishes(sim: Simulation): void {
  for (const skirmish of SKIRMISHES) {
    for (const member of skirmish.members) {
      const left = spawnSettlerAtNode(
        sim,
        member.person,
        cellAnchorNode(skirmish.x + member.dx, skirmish.y + member.dy),
        HUMAN_PLAYER,
      );
      equipSkirmishUnit(sim, left, member.armor, 'amulet_frost');
      sim.world.mut(left, Stance).mode = systems.MILITARY_MODE.ATTACK;

      const right = spawnSettlerAtNode(
        sim,
        member.person,
        cellAnchorNode(skirmish.x + skirmish.gap - member.dx, skirmish.y + member.dy),
        ENEMY_PLAYER,
      );
      equipSkirmishUnit(sim, right, member.armor, member.rightAmulet ?? skirmish.rightAmulet);
      sim.world.mut(right, Stance).mode = systems.MILITARY_MODE.ATTACK;
    }
  }
  for (const lane of CHASE_LANES) {
    const chaser = spawnSettlerAtNode(
      sim,
      ARMED.shortSword,
      cellAnchorNode(CHASE.chaserX, lane.y),
      HUMAN_PLAYER,
    );
    equipSkirmishUnit(sim, chaser, 'armor_leather', lane.chaserAmulet);
    sim.world.mut(chaser, Stance).mode = systems.MILITARY_MODE.ATTACK;

    const archer = spawnSettlerAtNode(
      sim,
      ARMED.longBow,
      cellAnchorNode(CHASE.archerX, lane.y),
      ENEMY_PLAYER,
    );
    equipSkirmishUnit(sim, archer, 'armor_leather', undefined);
    sim.world.mut(archer, Stance).mode = systems.MILITARY_MODE.IGNORE;

    const retreatGoal = cellAnchorNode(CHASE.retreatX, lane.y);
    sim.enqueueSetup({ kind: 'moveUnit', entity: archer, x: retreatGoal.hx, y: retreatGoal.hy });
    sim.enqueueSetup({ kind: 'attackUnit', entity: chaser, target: archer });
  }
}

interface Cast {
  readonly chilled: Entity;
  readonly frozen: Entity;
  /** An enemy in the frozen swordsman's reach, which he would cut down if he could move. */
  readonly bait: Entity;
  readonly doomed: Entity;
  readonly frostedWalker: Entity;
  readonly plainWalker: Entity;
}
const casts = new WeakMap<Simulation, Cast>();

function build(sim: Simulation): void {
  const row = ROW_JOBS.map((job, i) =>
    spawnSettlerAtNode(sim, job, cellAnchorNode(ROW_X + i * ROW_STEP, ROW_Y), HUMAN_PLAYER),
  );
  const chilled = row[0];
  const frozen = row[FROZEN_IN_ROW];
  // A swing in flight for the ice to catch.
  const duelNode = cellAnchorNode(DUEL.x, DUEL.y);
  const fighter = spawnSettlerAtNode(sim, ARMED.shortSword, duelNode, HUMAN_PLAYER);
  const dummy = spawnSettlerAtNode(sim, JOB_SOLDIER, { hx: duelNode.hx + 1, hy: duelNode.hy }, ENEMY_PLAYER);
  sim.world.mut(dummy, Health).hitpoints = ENDURANCE;
  const fatalNode = cellAnchorNode(FATAL.x, FATAL.y);
  const killer = spawnSettlerAtNode(sim, ARMED.ironSpear, fatalNode, HUMAN_PLAYER);
  const doomed = spawnSettlerAtNode(
    sim,
    JOB_SOLDIER,
    { hx: fatalNode.hx + 1, hy: fatalNode.hy },
    ENEMY_PLAYER,
  );
  sim.world.mut(doomed, Health).hitpoints = 1;
  const frozenNode = cellAnchorNode(ROW_X + FROZEN_IN_ROW * ROW_STEP, ROW_Y);
  const bait = spawnSettlerAtNode(
    sim,
    JOB_SOLDIER,
    { hx: frozenNode.hx + 1, hy: frozenNode.hy },
    ENEMY_PLAYER,
  );
  sim.world.mut(bait, Health).hitpoints = ENDURANCE;
  for (const passive of [dummy, doomed, bait]) {
    sim.world.mut(passive, Stance).mode = systems.MILITARY_MODE.IGNORE;
    components.setMissionBehaviour(sim.world, passive, MISSION_BEHAVIOUR.PASSIVE, true);
  }
  const frostedWalker = spawnSettlerAtNode(
    sim,
    JOB_CIVILIST,
    cellAnchorNode(WALK.fromX, WALK.y),
    HUMAN_PLAYER,
  );
  const plainWalker = spawnSettlerAtNode(
    sim,
    JOB_CIVILIST,
    cellAnchorNode(WALK.fromX, WALK.besideY),
    HUMAN_PLAYER,
  );
  if (chilled === undefined || frozen === undefined) return;
  casts.set(sim, { chilled, frozen, bait, doomed, frostedWalker, plainWalker });
  sim.enqueueSetup({ kind: 'debugChill', target: frostedWalker, points: HEAVY_FROST });
  for (const [walker, y] of [
    [frostedWalker, WALK.y],
    [plainWalker, WALK.besideY],
  ] as const) {
    const goal = cellAnchorNode(WALK.toX, y);
    sim.enqueueSetup({ kind: 'moveUnit', entity: walker, x: goal.hx, y: goal.hy });
  }
  sim.enqueueSetup({ kind: 'debugChill', target: chilled, points: HALF_FROST });
  sim.enqueueSetup({ kind: 'debugChill', target: frozen, points: FROST_FULL });
  sim.enqueueSetup({ kind: 'debugChill', target: doomed, points: FROST_FULL });
  sim.enqueueSetup({ kind: 'attackUnit', entity: fighter, target: dummy });
  sim.enqueueSetup({ kind: 'attackUnit', entity: killer, target: doomed });
  spawnSkirmishes(sim);
}

/** One trusted command per body on the map that `picks` accepts. */
function forBodies(
  snapshot: WorldSnapshot,
  command: (target: Entity) => Command,
  picks: (entity: WorldSnapshot['entities'][number]) => boolean = () => true,
): StageOrder[] {
  return snapshot.entities
    .filter((entity) => 'Settler' in entity.components && 'Position' in entity.components && picks(entity))
    .map((entity) => ({ by: 'admin', command: command(entity.id as Entity) }));
}

const frozenInSnapshot = (entity: WorldSnapshot['entities'][number]): boolean =>
  (entity.components.CurrentAtomic as { effect?: { kind?: unknown } } | undefined)?.effect?.kind === 'frozen';

const STAGE_ACTIONS = [
  {
    label: 'chill',
    kind: 'orders' as const,
    orders: (snapshot: WorldSnapshot) =>
      forBodies(snapshot, (target) => ({ kind: 'debugChill', target, points: CHILL_STEP })),
  },
  {
    label: 'freeze',
    kind: 'orders' as const,
    orders: (snapshot: WorldSnapshot) =>
      forBodies(snapshot, (target) => ({ kind: 'debugChill', target, points: FROST_FULL })),
  },
  {
    label: 'shatter',
    kind: 'orders' as const,
    orders: (snapshot: WorldSnapshot) =>
      forBodies(snapshot, (target) => ({ kind: 'debugKill', target }), frozenInSnapshot),
  },
];

export const frostScene: SceneDefinition = {
  id: 'frost',
  seed: 29,
  terrain: grassTerrain(76, 62),
  build,
  initialZoom: VIEW.zoom,
  runTicks: RUN_TICKS,
  stages: [
    {
      id: 'skirmishes',
      focus: VIEW.focus,
      zoom: VIEW.zoom,
      actions: STAGE_ACTIONS,
    },
    {
      id: 'bodies',
      focus: BODIES_VIEW.focus,
      zoom: BODIES_VIEW.zoom,
      actions: STAGE_ACTIONS,
    },
  ],
  checks: [
    {
      label: 'half a frost melts without freezing the body',
      predicate: (sim) => {
        const cast = casts.get(sim);
        if (cast === undefined || isFrozen(sim.world, cast.chilled)) return false;
        return frostAt(sim.world, cast.chilled, RUN_TICKS) < HALF_FROST;
      },
    },
    {
      label: 'a full frost holds a swordsman frozen with an enemy in his reach',
      predicate: (sim) => {
        const cast = casts.get(sim);
        // A swing would have taken the ice's place as his running clip.
        return cast !== undefined && sim.world.isAlive(cast.bait) && isFrozen(sim.world, cast.frozen);
      },
    },
    {
      label: 'frost slows a walker beside one without it',
      predicate: (sim) => {
        const cast = casts.get(sim);
        if (cast === undefined) return false;
        const frosted = sim.world.get(cast.frostedWalker, Position).x;
        return frosted < sim.world.get(cast.plainWalker, Position).x;
      },
    },
    {
      label: 'a frozen body can be killed',
      predicate: (sim) => {
        const cast = casts.get(sim);
        return cast !== undefined && !sim.world.isAlive(cast.doomed);
      },
    },
  ],
};
