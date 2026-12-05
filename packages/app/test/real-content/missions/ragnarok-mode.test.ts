import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  hexDistanceBetween,
  type LoweredMapScript,
  type MapModules,
  type MapSiege,
  MISSION_BEHAVIOUR,
  mapLobbySlots,
  playedJob,
} from '@open-northland/data';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { type LoweredScript, TextsDocument } from '@open-northland/map-format';
import {
  components,
  type Entity,
  nodeOfPosition,
  type Simulation,
  systems,
  TICKS_PER_SECOND,
} from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { buildMapWorld } from '../../../src/entries/map/world.js';
import { mapScriptWorld } from '../../../src/game/world/mission-script.js';
import { contentDir, hasRealIr, loadContentUnderTest, rawIrUnderTest, servedTerrain } from '../helpers.js';
import { realLoweredScript, realMapPath, realMapSessionWorld } from '../real-map-world.js';

/** Ragnarök, the fortress map played as a siege: a map of its own whose script carries the modules. */
const MAP_ID = 'specjalna_forteca_ragnarok';
const AUTHORED_PLAYER_SEATS = [0, 1, 2, 3];
const VILLAGE_SEATS = [4, 5];
/** Owner ruling: Lord Usurper stands a fifth taller than his men. */
const LORD_SCALE_PCT = 120;
const LORD_HITPOINTS = 30_000;
/** Lord Usurper's class, the soldier's profession he stores and the weapon good that plays him as it. */
const LORD_JOB = 'soldier_sword_long';
const LORD_PROFESSION = 'soldier_unarmed';
const LORD_WEAPON = 'sword_long';
const LORD_TRIBE = 'frank';
/** Beyond orders and every scripted list, with the hero glow and needs that never change. */
const LORD_MARKS =
  MISSION_BEHAVIOUR.NOT_CONTROLLABLE | MISSION_BEHAVIOUR.GLOWS | MISSION_BEHAVIOUR.NEEDS_FROZEN;

const shipped = (): boolean => hasRealIr() && existsSync(realMapPath(MAP_ID));

function lowered(): LoweredScript {
  const found = realLoweredScript(MAP_ID);
  if (found === null) throw new Error(`no decoded script for ${MAP_ID}`);
  return found;
}

function script(): LoweredMapScript {
  return lowered().script;
}

function realMapStrings(): TextsDocument {
  return TextsDocument.parse(
    JSON.parse(readFileSync(resolve(contentDir(), `maps/${MAP_ID}.texts.json`), 'utf8')),
  );
}

describe.runIf(shipped())('Ragnarök as shipped', () => {
  it('opens the two villages as player seats', () => {
    const claimable = mapLobbySlots(script())
      .filter((slot) => slot.claimable)
      .map((slot) => slot.player);

    expect(claimable).toEqual([...AUTHORED_PLAYER_SEATS, ...VILLAGE_SEATS]);
  });
});

describe.runIf(shipped())('the plain’s deposits on a Ragnarök world', () => {
  /** The map's last mission lays the plain's clay pits and cedars in the match's first seconds. */
  const DEPOSITS_MISSION = 'Plain clay pit and cedars';
  const CLAY_PITS = 20;
  const CEDARS = 34;
  /** Long enough for the opening page's pass and the next one, which reaches the last mission. */
  const FIRST_PASSES_TICKS = 5 * TICKS_PER_SECOND;

  it('lays every clay pit and cedar of the last mission as a harvestable resource with stock', async () => {
    const mission = script().missions.at(-1);
    expect(mission?.debugName).toBe(DEPOSITS_MISSION);
    const laid = (mission?.results ?? []).flatMap((line) => (line.opcode === 'SetLandscape' ? [line] : []));
    expect(laid).toHaveLength(CLAY_PITS + CEDARS);

    const sim = await realMapSessionWorld(`?map=${MAP_ID}&player=0&seed=7`);
    sim.run(FIRST_PASSES_TICKS);
    const goodOf = (id: string) => sim.content.goods.find((good) => good.id === id)?.typeId ?? -1;
    const byNode = new Map<string, Entity[]>();
    for (const e of sim.world.query(components.Resource, components.Position)) {
      const at = sim.world.get(e, components.Position);
      const node = nodeOfPosition(at.x, at.y);
      const key = `${node.hx},${node.hy}`;
      byNode.set(key, [...(byNode.get(key) ?? []), e]);
    }
    const kinds = new Map<number, number>();
    for (const line of laid) {
      const key = `${line.point.hx},${line.point.hy}`;
      const [node, ...more] = byNode.get(key) ?? [];
      expect(node, key).toBeDefined();
      expect(more, key).toEqual([]);
      if (node === undefined) continue;
      const resource = sim.world.get(node, components.Resource);
      expect(resource.remaining, key).toBeGreaterThan(0);
      kinds.set(resource.goodType, (kinds.get(resource.goodType) ?? 0) + 1);
    }
    expect(Object.fromEntries(kinds)).toEqual({ [goodOf('mud')]: CLAY_PITS, [goodOf('wood')]: CEDARS });
  });
});

describe.runIf(shipped())('every player seat of a Ragnarök world', () => {
  const PLAYER_SEATS = [...AUTHORED_PLAYER_SEATS, ...VILLAGE_SEATS];
  const FORTRESS_SIDE = [6, 7, 8, 9, 10, 11, 12];
  /** Idle seats keep their soldiers, which a computer seat would demobilize at the first turn. */
  const SEARCH = `?map=${MAP_ID}&player=0&idle=1,2,3,4,5&seed=7`;
  /** The most map points any of seat 0's people stands from its headquarters. */
  const START_REACH = 20;
  /** How near its headquarters no one stands, in map points: the house's body. */
  const HOUSE_CLEARANCE = 6;

  function headquartersOf(sim: Simulation, seat: number): Entity {
    const house = [...sim.world.query(components.Building, components.Owner)].find(
      (e) => sim.world.get(e, components.Owner).player === seat,
    );
    if (house === undefined) throw new Error(`seat ${seat} has no house`);
    return house;
  }

  function peopleOf(sim: Simulation, seat: number): Entity[] {
    return [...sim.world.query(components.Person, components.Owner)].filter(
      (e) => sim.world.get(e, components.Owner).player === seat,
    );
  }

  /** What a seat starts with, in names and counts only: its people with their trades and gear, its
   *  house's stock, its papers, its diplomacy locks with the fortress side and its discoveries. */
  function startOf(sim: Simulation, seat: number) {
    const w = sim.world;
    const job = new Map(sim.content.jobs.map((j) => [j.typeId, j.id]));
    const good = new Map(sim.content.goods.map((g) => [g.typeId, g.id]));
    const people = peopleOf(sim, seat)
      .map((e) => {
        const eq = w.tryGet(e, components.Equipment);
        const gear = eq === undefined ? [] : [eq.weapon, eq.armor, eq.tool, ...eq.misc];
        const carried = w.tryGet(e, components.Carrying);
        return [
          job.get(w.get(e, components.Settler).jobType ?? -1),
          w.has(e, components.Female) ? 'female' : 'male',
          ...gear.flatMap((slot) => (slot === null ? [] : [good.get(slot.goodType)])),
          ...(carried === undefined ? [] : [`${good.get(carried.goodType)} x${carried.amount}`]),
        ].join(' ');
      })
      .sort();
    const house = headquartersOf(sim, seat);
    const stock = [...(w.tryGet(house, components.Stockpile)?.amounts ?? [])]
      .map(([type, amount]) => `${good.get(type)} ${amount}`)
      .sort();
    const papers = components
      .playerPaperSlots(w, seat)
      .flatMap((paper) => (paper === null ? [] : [`${paper.kind} ${paper.param}`]))
      .sort();
    const discoveries = w.lowestEntityWith(components.TechnologyDiscoveries);
    const discovered =
      discoveries === null
        ? []
        : w
            .get(discoveries, components.TechnologyDiscoveries)
            .rows.filter((row) => row.player === seat)
            .map((row) => `${row.kind} ${row.typeId}`)
            .sort();
    const locks = FORTRESS_SIDE.filter((other) => components.diplomacyLocked(w, seat, other));
    return {
      house: w.get(house, components.Building).buildingType,
      people,
      stock,
      papers,
      locks,
      discovered,
    };
  }

  it('starts each seat with what seat 0 starts with', async () => {
    const sim = await realMapSessionWorld(SEARCH);
    sim.run(2);
    const seat0 = startOf(sim, 0);
    expect(seat0.people.length).toBeGreaterThan(0);
    expect(seat0.papers.length).toBeGreaterThan(0);
    expect(seat0.locks).toEqual(FORTRESS_SIDE);
    for (const seat of PLAYER_SEATS) expect(startOf(sim, seat), `seat ${seat}`).toEqual(seat0);

    // The gatherers' authored picks, which the counters above do not show.
    const picks = (seat: number) =>
      lowered()
        .entities.humans.filter((h) => h.player === seat)
        .map((h) => `${h.role} ${h.producedGood ?? ''}`)
        .sort();
    for (const seat of PLAYER_SEATS) expect(picks(seat), `seat ${seat}`).toEqual(picks(0));
  });

  /** The area every seat is shown at the start: the fortress and its range, in the script's own units. */
  const FORTRESS = { hx: 245, hy: 246 };
  const FORTRESS_RANGE = 40;

  it('shows each seat the fortress at the start', () => {
    const reveals = script()
      .missions.flatMap((m) => m.results)
      .flatMap((line) => (line.opcode === 'ExploreArea' ? [line] : []))
      .filter(
        ({ point, range }) =>
          point.hx === FORTRESS.hx && point.hy === FORTRESS.hy && range === FORTRESS_RANGE,
      )
      .map((line) => line.player);
    expect([...new Set(reveals)].sort()).toEqual(PLAYER_SEATS);
  });

  it('stands each seat’s people near its headquarters on open ground of its land', async () => {
    const sim = await realMapSessionWorld(SEARCH);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('no terrain');
    const node = (e: Entity) => {
      const at = sim.world.get(e, components.Position);
      return nodeOfPosition(at.x, at.y);
    };
    const resources = new Set(
      [...sim.world.query(components.Resource, components.Position)].map((e) => {
        const at = node(e);
        return `${at.hx},${at.hy}`;
      }),
    );
    for (const seat of PLAYER_SEATS) {
      const people = peopleOf(sim, seat).map(node);
      const home = node(headquartersOf(sim, seat));
      const land = terrain.componentOf(terrain.nodeAt(people[0]?.hx ?? 0, people[0]?.hy ?? 0));
      for (const at of people) {
        const label = `seat ${seat} at ${at.hx},${at.hy}`;
        const n = terrain.nodeAt(at.hx, at.hy);
        expect(terrain.isWalkable(n) && terrain.componentOf(n) === land, label).toBe(true);
        expect(resources.has(`${at.hx},${at.hy}`), label).toBe(false);
        const away = hexDistanceBetween(at.hx, at.hy, home.hx, home.hy);
        expect(away, label).toBeGreaterThanOrEqual(HOUSE_CLEARANCE);
        expect(away, label).toBeLessThanOrEqual(START_REACH);
      }
    }
  });
});

describe.runIf(shipped())('a Ragnarök attack', () => {
  const FORTRESS = 6;
  const HUMAN_SEAT = 0;
  const COMPUTER_SEATS = [1, 2, 3];
  /** Left idle: its people stand, so it is attacked like any played seat. */
  const IDLE_SEAT = 4;
  const ABSENT_SEAT = 5;
  const FORTRESS_SIDE = [FORTRESS, 7, 8, 9, 10, 11, 12];
  /** The first launch moved this early, so the run reaches it in seconds of sim time. */
  const EARLY_LAUNCH_SECONDS = 20;
  const TICKS_PER_SECOND = 12;
  /** Two handler rounds for the raider to list and order its band, then a minute of march. */
  const MARCH_TICKS = 2 * systems.AI_HANDLER_ROUND_TICKS + 60 * TICKS_PER_SECOND;
  /** How far march ground the band covers at the least, in map points. */
  const MARCHED = 20;
  /** The most ships a wave sends against one seat, each from its own landing point. */
  const MAX_SHIPS = 5;
  /** The mean distance of the garrison from the keep: its Defend posts lie within 40 of it. */
  const GARRISON_REACH = 40;

  function ragnarok(): MapModules & { readonly siege: MapSiege } {
    const modules = script().modules;
    const siege = modules?.siege;
    if (modules === undefined || siege === undefined) throw new Error('Ragnarök runs no siege');
    return { ...modules, siege };
  }

  /** Ragnarök's modules with the siege `change` makes. */
  function withSiege(change: (siege: MapSiege) => MapSiege): MapModules {
    const real = ragnarok();
    return { ...real, siege: change(real.siege) };
  }

  /** The modules with the first launch at {@link EARLY_LAUNCH_SECONDS}. */
  function earlyAttack(): MapModules & { readonly siege: MapSiege } {
    const real = ragnarok();
    const [first, ...later] = real.siege.attacks.launches;
    if (first === undefined) throw new Error('no first launch');
    const siege = {
      ...real.siege,
      attacks: { ...real.siege.attacks, launches: [{ ...first, atSeconds: EARLY_LAUNCH_SECONDS }, ...later] },
    };
    return { ...real, siege };
  }

  /** The content type a slug names in `rows`; -1 for none. */
  const typeIn = (rows: readonly { id: string; typeId: number }[], slug: string): number =>
    rows.find((row) => row.id === slug)?.typeId ?? -1;

  async function earlyAttackWorld(
    modules: MapModules = earlyAttack(),
    absentSeats: readonly number[] = [ABSENT_SEAT],
  ): Promise<Simulation> {
    const ir = rawIrUnderTest() as ContentIr;
    const { merge } = await loadContentUnderTest();
    const { script: shippedScript, entities } = lowered();
    return buildMapWorld({
      seed: 7,
      map: servedTerrain(MAP_ID),
      entities,
      ir,
      content: { content: merge.content },
      machineSeats: [...COMPUTER_SEATS, ...FORTRESS_SIDE],
      absentSeats,
      assistantSeats: [0],
      script: { ...mapScriptWorld(shippedScript, ir), modules },
      ...NO_RULE_OVERRIDES,
      missions: false,
      berryBushes: false,
    }).sim;
  }

  function owned(sim: Simulation, seat: number): Entity[] {
    return [...sim.world.query(components.Person, components.Owner)].filter(
      (e) => sim.world.get(e, components.Owner).player === seat,
    );
  }

  function meanDistance(sim: Simulation, men: readonly Entity[], to: { x: number; y: number }): number {
    let sum = 0;
    for (const e of men) {
      const at = sim.world.get(e, components.Position);
      const node = nodeOfPosition(at.x, at.y);
      sum += hexDistanceBetween(node.hx, node.hy, to.x, to.y);
    }
    return sum / men.length;
  }

  it('sends each occupied seat’s raider its band from the keep, and leaves the garrison home', async () => {
    const sim = await earlyAttackWorld();
    const { stronghold: keep, attacks } = ragnarok().siege;
    const garrison = owned(sim, FORTRESS);
    const launch = EARLY_LAUNCH_SECONDS * TICKS_PER_SECOND;
    let launched: number[] | null = null;
    while (sim.tick < launch) {
      sim.step();
      for (const ev of sim.events.current())
        if (ev.kind === 'mapEscalationAttackLaunched') launched = [...ev.seats];
    }
    expect(launched).toEqual([0, ...COMPUTER_SEATS, IDLE_SEAT]);
    const firstWave = attacks.launches[0]?.landMen;
    const bands = new Map(attacks.targets.map((target) => [target, owned(sim, target.raider)]));
    for (const [target, band] of bands) {
      expect(band, `raider ${target.raider}`).toHaveLength(
        target.seat === ABSENT_SEAT ? 0 : (firstWave ?? -1),
      );
      if (band.length > 0) expect(meanDistance(sim, band, keep)).toBeLessThan(keep.range);
    }
    expect(sim.mapEscalationView()).toMatchObject({ wave: 1, attackRunning: true });

    sim.run(MARCH_TICKS);
    for (const [target, band] of bands) {
      // An idle seat's own soldiers may already have felled a few.
      const living = band.filter((e) => sim.world.has(e, components.Position));
      if (living.length === 0) continue;
      const from = hexDistanceBetween(keep.x, keep.y, target.x, target.y);
      expect(meanDistance(sim, living, target), `raider ${target.raider}`).toBeLessThan(from - MARCHED);
    }
    // The garrison is the fortress's own still, standing in the fortress; catapult crews stand nowhere.
    const standing = garrison.filter((e) => sim.world.has(e, components.Position));
    for (const e of garrison) expect(sim.world.tryGet(e, components.Owner)?.player).toBe(FORTRESS);
    expect(meanDistance(sim, standing, keep)).toBeLessThan(GARRISON_REACH);
  }, 300_000);

  it('brings every band to its seat’s headquarters within minutes, no man left standing idle', async () => {
    const sim = await earlyAttackWorld();
    const { targets } = ragnarok().siege.attacks;
    /** A band is at its target once every living man stands this near the headquarters, in map points. */
    const ARRIVED = 25;
    const WATCH_SECONDS = 300;
    /** The longest a man may stand on one node with nothing to fight or strike while his seat still has
     *  an aim: a seat razed and emptied leaves its band standing. */
    const IDLE_SECONDS = 10;
    sim.run(EARLY_LAUNCH_SECONDS * TICKS_PER_SECOND + 1 - sim.tick);
    const bands = targets
      .map((target) => ({ target, men: owned(sim, target.raider) }))
      .filter((band) => band.men.length > 0);
    expect(bands.length).toBeGreaterThan(0);
    // An attack-move out of the keep, not a strike across the map: no man walks in the readied fight gait.
    sim.run(TICKS_PER_SECOND);
    for (const { men } of bands)
      for (const e of men) {
        expect(sim.world.get(e, components.PlayerOrder).attackMove).toBeDefined();
        expect(sim.world.has(e, components.Engagement)).toBe(false);
      }
    const nodeOf = (e: Entity) => {
      const at = sim.world.get(e, components.Position);
      return nodeOfPosition(at.x, at.y);
    };
    const busy = (e: Entity) =>
      sim.world.has(e, components.Engagement) ||
      sim.world.has(e, components.AttackOrder) ||
      sim.world.has(e, components.CurrentAtomic);
    const idle = new Map<Entity, { hx: number; hy: number; seconds: number }>();
    let longestIdle = 0;
    const arrived = new Set<number>();
    for (let second = 0; second < WATCH_SECONDS; second++) {
      sim.run(TICKS_PER_SECOND);
      for (const { target, men } of bands) {
        const living = men.filter((e) => sim.world.isAlive(e) && sim.world.has(e, components.Position));
        if (
          living.every((e) => hexDistanceBetween(nodeOf(e).hx, nodeOf(e).hy, target.x, target.y) <= ARRIVED)
        )
          arrived.add(target.seat);
        const aimed = components.mapEscalationProgress(sim.world).focus.some((f) => f.seat === target.seat);
        for (const e of living) {
          const at = nodeOf(e);
          const last = idle.get(e);
          const seconds =
            aimed && !busy(e) && last !== undefined && last.hx === at.hx && last.hy === at.hy
              ? last.seconds + 1
              : 0;
          idle.set(e, { ...at, seconds });
          longestIdle = Math.max(longestIdle, seconds);
        }
      }
    }
    expect([...arrived].sort()).toEqual(bands.map((band) => band.target.seat).sort());
    expect(longestIdle).toBeLessThan(IDLE_SECONDS);
  }, 600_000);

  it('gears the fortress side’s soldiers, existing and new, and raises a lost catapult again', async () => {
    const early = earlyAttack();
    const gear = early.gearSchedule;
    const respawn = early.siege.catapults;
    if (gear === undefined || respawn === undefined) throw new Error('Ragnarök ships no gear or catapults');
    /** Every gear step one second apart from the second second on, all passed before the first launch. */
    const FIRST_STEP_SECONDS = 2;
    const CATAPULT_RESPAWN_SECONDS = 30;
    const siege: MapSiege = { ...early.siege, catapults: { respawnSeconds: CATAPULT_RESPAWN_SECONDS } };
    const sim = await earlyAttackWorld({
      ...early,
      siege,
      gearSchedule: {
        ...gear,
        steps: gear.steps.map((step, i) => ({ ...step, atSeconds: FIRST_STEP_SECONDS + i })),
      },
    });
    const goods = new Map(sim.content.goods.map((good) => [good.id, good]));
    const typeOf = (slug: string): number => goods.get(slug)?.typeId ?? -1;
    const heavyArmor = (gear.steps[1]?.grants[0]?.goods ?? []).map(typeOf);
    const amuletGrant = gear.steps
      .flatMap((step) => step.grants)
      .find((grant) => grant.goods.includes('amulet_defense'));
    const amulets = (amuletGrant?.goods ?? []).map(typeOf);
    const healDraught = typeOf('potion_heal_big');
    // The goods carry the effects the combat reads: armor tiers, the amulets' effects and a heal.
    for (const step of gear.steps)
      for (const grant of step.grants)
        for (const slug of grant.goods) expect(goods.get(slug)?.equip, slug).toBeDefined();
    const upgrades = gear.steps.flatMap((step) => step.weaponUpgrades);
    expect(upgrades.length).toBeGreaterThan(0);
    // Each better weapon arms the tribe's next class of the same kind.
    const tribe = typeIn(sim.content.tribes, siege.tribe);
    const armed = (slug: string) =>
      sim.content.weapons.find((w) => w.tribeType === tribe && w.goodType === typeOf(slug));
    for (const { from, to } of upgrades) {
      expect(armed(to)?.mainType, `${from} -> ${to}`).toBe(armed(from)?.mainType);
      expect(armed(to)?.jobType, `${from} -> ${to}`).not.toBe(armed(from)?.jobType);
    }
    expect(siege.jobMix.some((share) => share.weapon?.startsWith('spear') === true)).toBe(true);
    expect(goods.get('potion_heal_big')?.equip?.restorePct?.healthMax).toBeGreaterThan(0);
    expect(goods.get('amulet_defense')?.equip?.damageTakenPct).toBeDefined();

    // The porters' hauling carts are the fortress's vehicles too.
    const catapultType = sim.content.vehicles.find((v) => v.id === 'catapult')?.typeId;
    const fortressCatapults = () =>
      [...sim.world.query(components.Vehicle, components.Owner)].filter(
        (e) =>
          sim.world.get(e, components.Owner).player === FORTRESS &&
          sim.world.get(e, components.Vehicle).vehicleType === catapultType,
      );
    const catapults = fortressCatapults();
    expect(catapults.length).toBeGreaterThan(0);

    const [lord, ...others] = [...sim.world.query(components.ScriptedName, components.Equipment)];
    if (lord === undefined || others.length > 0) throw new Error('Ragnarök names one person, its lord');
    const placedWith = structuredClone(sim.world.get(lord, components.Equipment));
    sim.run((FIRST_STEP_SECONDS + gear.steps.length) * TICKS_PER_SECOND - sim.tick);
    // Lord Usurper keeps what he was placed with, and a tower's archers keep their bows.
    expect(sim.world.get(lord, components.Equipment)).toEqual(placedWith);
    const garrison = owned(sim, FORTRESS).filter(
      (e) =>
        sim.world.has(e, components.Equipment) &&
        !sim.world.has(e, components.ScriptedName) &&
        !sim.world.has(e, components.JobAssignment),
    );
    expect(garrison.length).toBeGreaterThan(gear.steps.length);
    const misc = (e: Entity) =>
      (sim.world.get(e, components.Equipment).misc ?? []).flatMap((slot) =>
        slot === null ? [] : [slot.goodType],
      );
    const worse = new Set(upgrades.map(({ from }) => typeOf(from)));
    for (const e of garrison) {
      const eq = sim.world.get(e, components.Equipment);
      expect(heavyArmor).toContain(eq.armor?.goodType);
      expect(eq.boots?.goodType).toBe(typeOf('shoes'));
      expect(eq.weapon).not.toBeNull();
      expect(worse.has(eq.weapon?.goodType ?? -1)).toBe(false);
      // He is played as the class the worn weapon arms.
      const worn = sim.content.weapons.find(
        (w) =>
          w.tribeType === sim.world.get(e, components.Settler).tribe && w.goodType === eq.weapon?.goodType,
      );
      expect(systems.playedJobOf(sim.world, sim.content, e)).toBe(worn?.jobType);
    }
    // Amulets and healing draughts are draws, so some soldiers carry one and some do not.
    for (const drawnGoods of [amulets, [healDraught]]) {
      const drawn = garrison.filter((e) => misc(e).some((good) => drawnGoods.includes(good))).length;
      expect(drawn).toBeGreaterThan(0);
      expect(drawn).toBeLessThan(garrison.length);
    }

    const [lost] = catapults;
    if (lost === undefined) throw new Error('no catapult');
    const spot = sim.world.get(lost, components.Vehicle).guard;
    sim.world.mut(lost, components.Health).hitpoints = 0;
    const lostSeconds = Math.ceil(sim.tick / TICKS_PER_SECOND);
    sim.run((EARLY_LAUNCH_SECONDS + 1) * TICKS_PER_SECOND - sim.tick);
    const humanRaider = siege.attacks.targets.find((target) => target.seat === HUMAN_SEAT)?.raider;
    const band = humanRaider === undefined ? [] : owned(sim, humanRaider);
    expect(band.length).toBeGreaterThan(0);
    for (const e of band)
      expect(heavyArmor).toContain(sim.world.tryGet(e, components.Equipment)?.armor?.goodType);
    expect(fortressCatapults()).toHaveLength(catapults.length - 1);

    // Seen lost within a second; the first refill beat a full wait after that raises it.
    const beatSeconds = siege.guard.refill.everySeconds;
    const dueSeconds = lostSeconds + 1 + CATAPULT_RESPAWN_SECONDS;
    const firstBeat = Math.ceil(dueSeconds / beatSeconds) * beatSeconds * TICKS_PER_SECOND;
    sim.run(firstBeat + TICKS_PER_SECOND - sim.tick);
    const back = fortressCatapults().filter((e) => !catapults.includes(e));
    expect(back).toHaveLength(1);
    expect(sim.world.get(back[0] as Entity, components.Vehicle).guard).toEqual(spot);
  }, 300_000);

  it('lands every ship of a full wave at its own landing point, on the land its men walk to the target', async () => {
    const real = ragnarok().siege;
    const landingWave = real.attacks.launches.find((row) => row.ships === MAX_SHIPS);
    if (landingWave === undefined || real.landings === undefined)
      throw new Error('Ragnarök ships no full landing wave');
    // The first full landing wave moved to the first launch, every seat occupied.
    const siege: MapSiege = {
      ...real,
      attacks: {
        ...real.attacks,
        launches: [{ ...landingWave, atSeconds: EARLY_LAUNCH_SECONDS }, ...real.attacks.launches.slice(1)],
      },
    };
    const sim = await earlyAttackWorld(
      withSiege(() => siege),
      [],
    );
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('no terrain');
    /** Time for the farthest ship to sail in, set its men down, and sail back off the map. */
    const VOYAGE_SECONDS = 240;
    /** How near its landing point a ship's men step ashore, in map points. */
    const ASHORE = 8;
    const { targets } = siege.attacks;
    let landed: readonly number[] = [];
    sim.run(EARLY_LAUNCH_SECONDS * TICKS_PER_SECOND - sim.tick - 1);
    sim.step();
    for (const ev of sim.events.current()) if (ev.kind === 'mapEscalationLanding') landed = ev.seats;
    expect(landed).toEqual(targets.map((target) => target.seat));
    const ships = () =>
      [...sim.world.query(components.Vehicle, components.Owner)].filter((e) =>
        targets.some((target) => target.raider === sim.world.get(e, components.Owner).player),
      );
    const riders = [...sim.world.query(components.Rider)];
    // Each landing point's ship and the men riding it, commander's seat included, by the ship's record.
    const voyages = components.mapEscalationProgress(sim.world).landings.map((record) => {
      const target = targets.find((t) => t.seat === record.seat);
      const point = target?.landings[record.point];
      if (target === undefined || point === undefined) throw new Error(`no landing ${record.point}`);
      const men = riders.filter((e) => sim.world.get(e, components.Rider).vehicle === record.ship);
      return { target, point, men, label: `seat ${target.seat} landing ${record.point}` };
    });
    expect(voyages.map((v) => v.label)).toEqual(
      targets.flatMap((t) => t.landings.map((_, i) => `seat ${t.seat} landing ${i}`)),
    );
    expect(ships()).toHaveLength(voyages.length);
    for (const v of voyages) expect(v.men, v.label).toHaveLength(real.landings.menPerShip);

    // Each band's distance from its landing point on the tick its last man steps ashore.
    const landedAt = new Map<(typeof voyages)[number], number>();
    while (
      sim.tick < (EARLY_LAUNCH_SECONDS + VOYAGE_SECONDS) * TICKS_PER_SECOND &&
      landedAt.size < voyages.length
    ) {
      sim.step();
      for (const v of voyages)
        if (!landedAt.has(v) && v.men.every((e) => sim.world.has(e, components.Position)))
          landedAt.set(v, meanDistance(sim, v.men, v.point));
    }
    for (const v of voyages) {
      expect(landedAt.get(v), v.label).toBeLessThan(ASHORE);
      const shore = terrain.componentOf(terrain.nodeAt(v.point.x, v.point.y));
      expect(shore, v.label).toBe(terrain.componentOf(terrain.nodeAt(v.target.x, v.target.y)));
    }
    while (sim.tick < (EARLY_LAUNCH_SECONDS + 2 * VOYAGE_SECONDS) * TICKS_PER_SECOND && ships().length > 0)
      sim.step();
    expect(ships()).toEqual([]);
  }, 900_000);

  it('has the computer turn its seats’ placed soldiers into workers in the first minute, the human seat keeping its own', async () => {
    const placedSoldiers = (seat: number) =>
      lowered().entities.humans.filter((h) => h.player === seat && h.role?.startsWith('soldier_') === true)
        .length;
    /** The computer player turns a seat's start soldiers into builders within its first game minute. */
    const FIRST_MINUTE_TICKS = 60 * TICKS_PER_SECOND;
    const sim = await earlyAttackWorld(ragnarok());
    sim.run(FIRST_MINUTE_TICKS - sim.tick);
    const soldiers = (seat: number) =>
      owned(sim, seat).filter((e) =>
        systems.isSoldierJob(sim.content, sim.world.get(e, components.Settler).jobType),
      ).length;

    expect(soldiers(HUMAN_SEAT)).toBe(placedSoldiers(HUMAN_SEAT));
    expect(soldiers(HUMAN_SEAT)).toBeGreaterThan(0);
    for (const seat of COMPUTER_SEATS) {
      expect(placedSoldiers(seat), `seat ${seat}`).toBeGreaterThan(0);
      expect(soldiers(seat), `seat ${seat}`).toBe(0);
    }
  }, 300_000);

  it('keeps the fortress’s builders and porters: a razed palisade goes up again, a pile at a gate is carted in', async () => {
    const { siege } = ragnarok();
    const { builders, porters, stronghold: keep } = siege;
    if (builders === undefined || porters === undefined) throw new Error('Ragnarök keeps no fortress crew');
    const sim = await earlyAttackWorld(ragnarok());
    const w = sim.world;
    const jobOf = (slug: string) => sim.content.jobs.find((job) => job.id === slug)?.typeId ?? -1;
    const crew = (slug: string) =>
      owned(sim, FORTRESS).filter((e) => w.get(e, components.Settler).jobType === jobOf(slug));
    const store = [...w.query(components.Building, components.Owner)].find(
      (e) =>
        w.get(e, components.Owner).player === FORTRESS &&
        sim.content.buildings.find((b) => b.typeId === w.get(e, components.Building).buildingType)?.kind ===
          'storage',
    );
    if (store === undefined) throw new Error('the fortress has no store');
    /** The first refill beat makes the crew; the first launch lies half an hour out. */
    const CREWED_SECONDS = siege.guard.refill.everySeconds + 1;
    /** Beside the north gate, 47 map points from the keep. */
    const GATE_PILE = { x: 252, y: 196 };
    /** The outermost palisade stands 56 map points from the keep. */
    const FORTRESS_REACH = 60;
    const HAUL_SECONDS = 360;

    sim.run(CREWED_SECONDS * TICKS_PER_SECOND - sim.tick);
    expect(crew('builder')).toHaveLength(builders.count);
    const carriers = crew('carrier').filter(
      (e) => w.tryGet(e, components.JobAssignment)?.workplace === store,
    );
    expect(carriers).toHaveLength(porters.count);
    for (const e of carriers) expect(w.has(e, components.HaulingCart)).toBe(true);

    const nodeOf = (e: Entity) => {
      const at = w.get(e, components.Position);
      return nodeOfPosition(at.x, at.y);
    };
    const walls = [...w.query(components.Palisade, components.Owner)].filter(
      (e) => w.get(e, components.Owner).player === FORTRESS,
    );
    const fromKeep = (e: Entity) => hexDistanceBetween(nodeOf(e).hx, nodeOf(e).hy, keep.x, keep.y);
    const [razed] = walls.sort((a, b) => fromKeep(a) - fromKeep(b) || a - b);
    if (razed === undefined) throw new Error('the fortress has no palisade');
    const spot = nodeOf(razed);
    w.mut(razed, components.Health).hitpoints = 0;
    const sword = sim.content.goods.find((good) => good.id === 'sword_long')?.typeId ?? -1;
    const stocked = () => w.get(store, components.Stockpile).amounts.get(sword) ?? 0;
    const before = stocked();
    const pile = systems.createGroundGoods(w, { goodType: sword, amount: 4, ...GATE_PILE });
    const rebuilt = () =>
      [...w.query(components.Palisade, components.Position)].some((e) => {
        const at = nodeOf(e);
        return at.hx === spot.hx && at.hy === spot.hy && !w.has(e, components.UnderConstruction);
      });
    let most = before;
    let reach = 0;
    let raisedAt: number | null = null;
    const end = (CREWED_SECONDS + HAUL_SECONDS) * TICKS_PER_SECOND;
    while (sim.tick < end && (raisedAt === null || w.isAlive(pile) || most === before)) {
      sim.step();
      most = Math.max(most, stocked());
      if (raisedAt === null && sim.tick % TICKS_PER_SECOND === 0 && rebuilt()) raisedAt = sim.tick;
      for (const e of [...crew('builder'), ...carriers])
        if (w.has(e, components.Position)) reach = Math.max(reach, fromKeep(e));
    }
    // Without the crew the seat's four civilians stand at its posts and the site is never built.
    expect(raisedAt).not.toBeNull();
    expect(w.isAlive(pile)).toBe(false);
    expect(most).toBeGreaterThan(before);
    expect(reach).toBeLessThan(FORTRESS_REACH);
  }, 300_000);

  it('mans every fortress tower with its bows on the first beat', async () => {
    const modules = ragnarok();
    const { towerGarrison, guard } = modules.siege;
    if (towerGarrison === undefined) throw new Error('Ragnarök mans no towers');
    const sim = await earlyAttackWorld(modules);
    const w = sim.world;
    const towers = [...w.query(components.Building, components.Owner)].filter(
      (e) =>
        w.get(e, components.Owner).player === FORTRESS &&
        sim.content.buildings.find((b) => b.typeId === w.get(e, components.Building).buildingType)?.kind ===
          'tower',
    );
    /** The towers the owner counted in the fortress. */
    const FORTRESS_TOWERS = 16;
    expect(towers).toHaveLength(FORTRESS_TOWERS);

    sim.run((guard.refill.everySeconds + 1) * TICKS_PER_SECOND - sim.tick);
    // The map AI remembers every tower for rebuilding, each on its own anchor.
    const program = [...w.query(components.MapAiState)].find(
      (e) => w.get(e, components.MapAiState).player === FORTRESS,
    );
    const houses = program === undefined ? [] : w.get(program, components.MapAiState).houses;
    for (const e of towers) {
      const at = nodeOfPosition(w.get(e, components.Position).x, w.get(e, components.Position).y);
      expect(
        houses.some((house) => hexDistanceBetween(house.hx, house.hy, at.hx, at.hy) <= 2),
        `tower ${e}`,
      ).toBe(true);
    }
    for (const tower of towers) {
      const type = sim.content.buildings.find(
        (b) => b.typeId === w.get(tower, components.Building).buildingType,
      );
      const posted = [...w.query(components.JobAssignment, components.Settler)].filter(
        (e) => w.get(e, components.JobAssignment).workplace === tower,
      );
      const tribe = typeIn(sim.content.tribes, modules.siege.tribe);
      for (const slot of towerGarrison.slots) {
        // A slot names the soldier and his bow, as the tower's post does; the bow plays him as its class.
        const weaponGood = slot.weapon === undefined ? undefined : typeIn(sim.content.goods, slot.weapon);
        const soldier = typeIn(sim.content.jobs, slot.job);
        const jobType = playedJob(sim.content, { tribe, jobType: soldier, weaponGood });
        const posts =
          type?.workers.find((row) => row.jobType === soldier && row.weaponGood === weaponGood)?.count ?? 0;
        const men = posted.filter((e) => systems.playedJobOf(w, sim.content, e) === jobType);
        expect(posts, `tower ${tower} takes ${slot.weapon}`).toBeGreaterThan(0);
        expect(men, `tower ${tower} weapon ${slot.weapon}`).toHaveLength(Math.min(slot.count, posts));
      }
    }
  }, 300_000);

  it('stands Lord Usurper at the keep as a placed person of his own body, gear and name, holding his ground', async () => {
    const { stronghold: keep } = ragnarok().siege;
    const script = lowered();
    // The map's one person with a body of his own, named through the people group he stands alone in.
    const [lord, ...more] = script.entities.humans.filter((h) => h.hitpoints !== undefined);
    if (lord === undefined || more.length > 0) throw new Error('Ragnarök places no lone lord');
    const nameId = script.script.humanNames.find((row) => row.humanId === lord.missionId)?.stringId;
    expect(realMapStrings().texts[`t${nameId}`]?.pol).toBe('Lord Uzurpator');
    expect(lord).toMatchObject({
      role: LORD_PROFESSION,
      equipment: { weapon: LORD_WEAPON },
      tribe: LORD_TRIBE,
      player: FORTRESS,
      scalePct: LORD_SCALE_PCT,
    });

    const sim = await earlyAttackWorld();
    const w = sim.world;
    const named = [...w.query(components.ScriptedName)].filter(
      (e) => w.get(e, components.ScriptedName).stringId === nameId,
    );
    expect(named).toHaveLength(1);
    const hero = named[0] as Entity;
    expect(w.get(hero, components.Owner).player).toBe(FORTRESS);
    expect(typeIn(sim.content.jobs, LORD_PROFESSION)).toBe(w.get(hero, components.Settler).jobType);
    expect(typeIn(sim.content.jobs, LORD_JOB)).toBe(systems.playedJobOf(w, sim.content, hero));
    expect(typeIn(sim.content.tribes, LORD_TRIBE)).toBe(w.get(hero, components.Settler).tribe);
    expect(w.get(hero, components.MissionBehaviour).flags).toBe(LORD_MARKS);
    expect(w.get(hero, components.VisualScale).pct).toBe(LORD_SCALE_PCT);
    // A temple's aura near the keep lifts a man past his pool.
    expect(w.get(hero, components.Health).max).toBe(LORD_HITPOINTS);
    expect(w.get(hero, components.Health).hitpoints).toBeGreaterThanOrEqual(LORD_HITPOINTS);
    const at = w.get(hero, components.Position);
    const node = nodeOfPosition(at.x, at.y);
    expect(hexDistanceBetween(node.hx, node.hy, keep.x, keep.y)).toBeLessThan(keep.range);
    expect(w.get(hero, components.Stance)).toEqual({
      mode: systems.MILITARY_MODE.DEFEND,
      anchorCell: sim.terrain?.nodeAt(node.hx, node.hy),
    });
    const goods = new Map(sim.content.goods.map((good) => [good.typeId, good.id]));
    const eq = w.get(hero, components.Equipment);
    expect(goods.get(eq.weapon?.goodType ?? -1)).toBe(LORD_WEAPON);
    expect(goods.get(eq.armor?.goodType ?? -1)).toBe('armor_plate');
    const amulets = eq.misc.flatMap((slot) => (slot === null ? [] : [goods.get(slot.goodType)]));
    expect(amulets).toEqual(['amulet_strength', 'amulet_defense', 'amulet_crithit']);
  }, 300_000);
});
