import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  hexDistanceBetween,
  type LoweredMapScript,
  MISSION_BEHAVIOUR,
  mapLobbySlots,
  playedJob,
} from '@open-northland/data';
import { type LoweredScript, ScriptDocument, TextsDocument } from '@open-northland/map-format';
import {
  components,
  type Entity,
  nodeOfPosition,
  type Simulation,
  systems,
  TICKS_PER_SECOND,
} from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { contentDir, hasRealIr } from '../helpers.js';
import { realLoweredScript, realMapPath, realMapSessionWorld, realMapWorld } from '../real-map-world.js';

/** Ragnarök, the fortress map played as a siege: a map of its own, the siege its script's rules. */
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
  /** A mission lays the plain's clay pits and cedars in the match's first seconds. */
  const DEPOSITS_MISSION = 'Plain clay pit and cedars';
  const CLAY_PITS = 20;
  const CEDARS = 34;
  /** Long enough for the opening page's pass and the next one, which reaches the mission. */
  const FIRST_PASSES_TICKS = 5 * TICKS_PER_SECOND;

  it('lays every clay pit and cedar of its mission as a harvestable resource with stock', async () => {
    const mission = script().missions.find((row) => row.debugName === DEPOSITS_MISSION);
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
  const ABSENT_SEAT = 5;
  const FORTRESS_SIDE = [FORTRESS, 7, 8, 9, 10, 11, 12];
  /** The keep, where the guard and every land band come from, and its reach in map points. */
  const KEEP = { x: 250, y: 243, range: 10 };
  /** The script's first wave strikes at half an hour, ten men a seat. */
  const FIRST_WAVE_SECONDS = 1800;
  const FIRST_WAVE_MEN = 10;
  /** Its seventh wave sends five ships a seat, twenty men each, and twenty men by land. */
  const SHIP_WAVE_SECONDS = 9000;
  const SHIPS = 5;
  const SHIP_WAVE_LAND_MEN = 20;
  const MEN_PER_SHIP = 20;
  /** A wave moved this early, so the run reaches it in seconds of sim time. */
  const EARLY_SECONDS = 20;
  /** Past the first rule pass on or after {@link EARLY_SECONDS}, and its men placed. */
  const PAST_EARLY_TICKS = EARLY_SECONDS * TICKS_PER_SECOND + systems.MISSION_EVALUATION_TICKS + 1;
  /** The rule that gears newcomers looks every twenty seconds. */
  const NEWCOMER_SECONDS = 20;
  /** Two handler rounds for the raider to list and order its band, then a minute of march. */
  const MARCH_TICKS = 2 * systems.AI_HANDLER_ROUND_TICKS + 60 * TICKS_PER_SECOND;
  /** How far march ground the band covers at the least, in map points. */
  const MARCHED = 20;
  /** The mean distance of the garrison from the keep: its Defend posts lie within 40 of it. */
  const GARRISON_REACH = 40;

  type Rule = ScriptDocument['folders'][number]['rules'][number];

  /** A rule's one `timePassed`, or null. */
  const timerOf = (rule: Rule): number | null => {
    for (const c of rule.conditions) if (c.kind === 'timePassed' && c.not !== true) return c.seconds;
    return null;
  };

  /** Whether a rule waits on the keep standing: a wave's. */
  const waitsOnKeep = (rule: Rule): boolean => rule.conditions.some((c) => c.kind === 'buildingCountInArea');

  /** The script with the timer of each rule `pick` takes set to `seconds` of it and its rank among them. */
  function retimed(
    pick: (rule: Rule) => boolean,
    seconds: (old: number, rank: number) => number,
  ): (document: ScriptDocument) => ScriptDocument {
    return (document) => {
      let rank = 0;
      const folders = document.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) => {
          const old = timerOf(rule);
          if (old === null || !pick(rule)) return rule;
          const at = seconds(old, rank++);
          return {
            ...rule,
            conditions: rule.conditions.map((c) => (c.kind === 'timePassed' ? { ...c, seconds: at } : c)),
          };
        }),
      }));
      return { ...document, folders };
    };
  }

  /** The waves of `waveSeconds` moved to {@link EARLY_SECONDS}. */
  const earlyWave = (waveSeconds: number) =>
    retimed(
      (rule) => !rule.repeat && waitsOnKeep(rule) && timerOf(rule) === waveSeconds,
      () => EARLY_SECONDS,
    );

  async function world(
    edit: (document: ScriptDocument) => ScriptDocument = earlyWave(FIRST_WAVE_SECONDS),
    absentSeats: readonly number[] = [ABSENT_SEAT],
  ): Promise<Simulation> {
    const edited = realLoweredScript(MAP_ID, edit);
    if (edited === null) throw new Error(`no script for ${MAP_ID}`);
    const { sim } = await realMapWorld({
      mapId: MAP_ID,
      machineSeats: [...COMPUTER_SEATS, ...FORTRESS_SIDE],
      humanSeats: [HUMAN_SEAT],
      absentSeats,
      script: edited.script,
    });
    return sim;
  }

  /** Each target seat's raider, whose plan strikes it, and the plan's rally point near it. */
  function raiders(): ReadonlyMap<
    number,
    { readonly raider: number; readonly rally: { x: number; y: number } }
  > {
    const pairs = script().ai.flatMap((plan) =>
      plan.tasks.flatMap((task) =>
        task.kind === 'attackPlayer'
          ? [[task.player, { raider: plan.player, rally: { x: task.rallyX, y: task.rallyY } }] as const]
          : [],
      ),
    );
    return new Map(pairs);
  }

  /** The served script document, unedited. */
  function served(): ScriptDocument {
    const path = resolve(contentDir(), `maps/${MAP_ID}.script.json`);
    return ScriptDocument.parse(JSON.parse(readFileSync(path, 'utf8')));
  }

  function owned(sim: Simulation, seat: number): Entity[] {
    return [...sim.world.query(components.Person, components.Owner)].filter(
      (e) => sim.world.get(e, components.Owner).player === seat,
    );
  }

  function vehiclesOf(sim: Simulation, seat: number): Entity[] {
    return [...sim.world.query(components.Vehicle, components.Owner)].filter(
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

  /** The content type a slug names in `rows`; -1 for none. */
  const typeIn = (rows: readonly { id: string; typeId: number }[], slug: string): number =>
    rows.find((row) => row.id === slug)?.typeId ?? -1;

  it('sends each occupied seat’s raider its band from the keep, and leaves the garrison home', async () => {
    const sim = await world();
    const garrison = owned(sim, FORTRESS);
    sim.run(PAST_EARLY_TICKS - sim.tick);
    const bands = [...raiders()].map(([seat, { raider, rally }]) => ({
      seat,
      raider,
      rally,
      men: owned(sim, raider),
    }));
    expect(bands.map((band) => band.seat).sort()).toEqual([...AUTHORED_PLAYER_SEATS, ...VILLAGE_SEATS]);
    for (const { seat, raider, men } of bands) {
      expect(men, `raider ${raider}`).toHaveLength(seat === ABSENT_SEAT ? 0 : FIRST_WAVE_MEN);
      if (men.length > 0) expect(meanDistance(sim, men, KEEP)).toBeLessThan(KEEP.range);
    }

    sim.run(MARCH_TICKS);
    for (const { raider, rally, men } of bands) {
      // An idle seat's own soldiers may already have felled a few.
      const living = men.filter((e) => sim.world.has(e, components.Position));
      if (living.length === 0) continue;
      const from = hexDistanceBetween(KEEP.x, KEEP.y, rally.x, rally.y);
      expect(meanDistance(sim, living, rally), `raider ${raider}`).toBeLessThan(from - MARCHED);
    }
    // The garrison is the fortress's own still, standing in the fortress; catapult crews stand nowhere.
    const standing = garrison.filter((e) => sim.world.has(e, components.Position));
    for (const e of garrison) expect(sim.world.tryGet(e, components.Owner)?.player).toBe(FORTRESS);
    expect(meanDistance(sim, standing, KEEP)).toBeLessThan(GARRISON_REACH);
  }, 300_000);

  it('lands a full wave’s ships at every seat, sets their men ashore and sails them off again', async () => {
    const sim = await world(earlyWave(SHIP_WAVE_SECONDS), []);
    /** Time for the farthest ship to sail in, set its men down, and sail back off the map. */
    const VOYAGE_SECONDS = 240;
    const seats = raiders();
    sim.run(PAST_EARLY_TICKS - sim.tick);
    for (const [seat, { raider }] of seats)
      expect(vehiclesOf(sim, raider), `seat ${seat}`).toHaveLength(SHIPS);
    sim.run(2 * VOYAGE_SECONDS * TICKS_PER_SECOND);
    for (const [seat, { raider }] of seats) {
      expect(vehiclesOf(sim, raider), `seat ${seat}`).toEqual([]);
      // The idle seats' own soldiers may have felled a few of the men put ashore.
      expect(owned(sim, raider).length, `seat ${seat}`).toBeGreaterThan(
        SHIP_WAVE_LAND_MEN + (SHIPS - 1) * MEN_PER_SHIP,
      );
    }
  }, 900_000);

  it('gears the fortress side’s soldiers, its lord left as placed, and raises a lost catapult again', async () => {
    /** Every gear step one second apart from the second second on. */
    const FIRST_STEP_SECONDS = 2;
    const CATAPULT_RESPAWN_SECONDS = 30;
    const isStep = (rule: Rule) => !rule.repeat && rule.actions.some((a) => a.kind === 'equipPeople');
    const isRebuild = (rule: Rule) =>
      rule.actions.some((a) => a.kind === 'spawnVehicle' && a.vehicleType === 'catapult');
    const steps = retimed(isStep, (_, rank) => FIRST_STEP_SECONDS + rank);
    const rebuilds = retimed(isRebuild, () => CATAPULT_RESPAWN_SECONDS);
    const sim = await world((document) => rebuilds(steps(earlyWave(FIRST_WAVE_SECONDS)(document))));
    const stepCount = served()
      .folders.flatMap((folder) => folder.rules)
      .filter(isStep).length;
    const typeOf = (slug: string): number => typeIn(sim.content.goods, slug);
    const heavyArmor = ['armor_chain', 'armor_plate'].map(typeOf);
    const amulets = ['amulet_strength', 'amulet_defense', 'amulet_speed', 'amulet_crithit'].map(typeOf);
    const healDraught = typeOf('potion_heal_big');
    const worse = new Set(['spear_wooden', 'sword_short'].map(typeOf));

    const catapultType = typeIn(sim.content.vehicles, 'catapult');
    const fortressCatapults = () =>
      vehiclesOf(sim, FORTRESS).filter(
        (e) => sim.world.get(e, components.Vehicle).vehicleType === catapultType,
      );
    const catapults = fortressCatapults();
    expect(catapults.length).toBeGreaterThan(0);

    const [lord, ...others] = [...sim.world.query(components.ScriptedName, components.Equipment)];
    if (lord === undefined || others.length > 0) throw new Error('Ragnarök names one person, its lord');
    const placedWith = structuredClone(sim.world.get(lord, components.Equipment));
    // Each step restarts the newcomers' rule, which gears the tower archers made at the start.
    sim.run(
      (FIRST_STEP_SECONDS + stepCount + NEWCOMER_SECONDS) * TICKS_PER_SECOND +
        systems.MISSION_EVALUATION_TICKS -
        sim.tick,
    );
    expect(sim.world.get(lord, components.Equipment)).toEqual(placedWith);
    // A tower's archers keep their bows; the field takes every step.
    const garrison = owned(sim, FORTRESS).filter(
      (e) =>
        systems.isSoldierJob(sim.content, sim.world.get(e, components.Settler).jobType) &&
        !sim.world.has(e, components.ScriptedName) &&
        !sim.world.has(e, components.JobAssignment),
    );
    expect(garrison.length).toBeGreaterThan(stepCount);
    const misc = (e: Entity) =>
      (sim.world.get(e, components.Equipment).misc ?? []).flatMap((slot) =>
        slot === null ? [] : [slot.goodType],
      );
    for (const e of garrison) {
      const eq = sim.world.get(e, components.Equipment);
      expect(heavyArmor).toContain(eq.armor?.goodType);
      expect(eq.boots?.goodType).toBe(typeOf('shoes'));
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

    // The first wave's band comes geared like the guard, by the newcomers' rule.
    sim.run(
      PAST_EARLY_TICKS + NEWCOMER_SECONDS * TICKS_PER_SECOND + systems.MISSION_EVALUATION_TICKS - sim.tick,
    );
    const humanRaider = raiders().get(HUMAN_SEAT)?.raider;
    const band = humanRaider === undefined ? [] : owned(sim, humanRaider);
    expect(band.length).toBeGreaterThan(0);
    for (const e of band)
      expect(heavyArmor).toContain(sim.world.tryGet(e, components.Equipment)?.armor?.goodType);

    const [lost] = catapults;
    if (lost === undefined) throw new Error('no catapult');
    const spot = sim.world.get(lost, components.Position);
    sim.world.mut(lost, components.Health).hitpoints = 0;
    sim.run(TICKS_PER_SECOND);
    expect(fortressCatapults()).toHaveLength(catapults.length - 1);
    // Seen lost at a rule pass, raised at the first pass a full wait after that.
    sim.run(CATAPULT_RESPAWN_SECONDS * TICKS_PER_SECOND + 2 * systems.MISSION_EVALUATION_TICKS);
    const back = fortressCatapults().filter((e) => !catapults.includes(e));
    expect(back).toHaveLength(1);
    const at = sim.world.get(back[0] as Entity, components.Position);
    const node = (p: typeof at) => nodeOfPosition(p.x, p.y);
    expect(hexDistanceBetween(node(at).hx, node(at).hy, node(spot).hx, node(spot).hy)).toBeLessThanOrEqual(1);
  }, 300_000);

  it('has the computer turn its seats’ placed soldiers into workers in the first minute, the human seat keeping its own', async () => {
    const placedSoldiers = (seat: number) =>
      lowered().entities.humans.filter((h) => h.player === seat && h.role?.startsWith('soldier_') === true)
        .length;
    /** The computer player turns a seat's start soldiers into builders within its first game minute. */
    const FIRST_MINUTE_TICKS = 60 * TICKS_PER_SECOND;
    const sim = await world();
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

  it('keeps the fortress’s builders, who raise a razed palisade again', async () => {
    /** The rule keeps eight builders, one a minute. */
    const BUILDERS = 8;
    const CREWED_SECONDS = 9 * 60;
    const BUILD_SECONDS = 360;
    const sim = await world();
    const w = sim.world;
    const builders = () =>
      owned(sim, FORTRESS).filter(
        (e) => w.get(e, components.Settler).jobType === typeIn(sim.content.jobs, 'builder'),
      );
    sim.run(CREWED_SECONDS * TICKS_PER_SECOND - sim.tick);
    expect(builders()).toHaveLength(BUILDERS);

    const nodeOf = (e: Entity) => {
      const at = w.get(e, components.Position);
      return nodeOfPosition(at.x, at.y);
    };
    const walls = [...w.query(components.Palisade, components.Owner)].filter(
      (e) => w.get(e, components.Owner).player === FORTRESS,
    );
    const fromKeep = (e: Entity) => hexDistanceBetween(nodeOf(e).hx, nodeOf(e).hy, KEEP.x, KEEP.y);
    const [razed] = walls.sort((a, b) => fromKeep(a) - fromKeep(b) || a - b);
    if (razed === undefined) throw new Error('the fortress has no palisade');
    const spot = nodeOf(razed);
    w.mut(razed, components.Health).hitpoints = 0;
    const rebuilt = () =>
      [...w.query(components.Palisade, components.Position)].some((e) => {
        const at = nodeOf(e);
        return at.hx === spot.hx && at.hy === spot.hy && !w.has(e, components.UnderConstruction);
      });
    const end = (CREWED_SECONDS + BUILD_SECONDS) * TICKS_PER_SECOND;
    while (sim.tick < end && !rebuilt()) sim.run(TICKS_PER_SECOND);
    expect(rebuilt()).toBe(true);
  }, 300_000);

  it('mans every fortress tower in full with its bows within its first minute', async () => {
    const sim = await world();
    const w = sim.world;
    const tribe = typeIn(sim.content.tribes, LORD_TRIBE);
    const towers = [...w.query(components.Building, components.Owner)].filter(
      (e) =>
        w.get(e, components.Owner).player === FORTRESS &&
        sim.content.buildings.find((b) => b.typeId === w.get(e, components.Building).buildingType)?.kind ===
          'tower',
    );
    /** The towers the owner counted in the fortress. */
    const FORTRESS_TOWERS = 16;
    expect(towers).toHaveLength(FORTRESS_TOWERS);
    sim.run(60 * TICKS_PER_SECOND - sim.tick);
    for (const tower of towers) {
      const type = sim.content.buildings.find(
        (b) => b.typeId === w.get(tower, components.Building).buildingType,
      );
      const posted = [...w.query(components.JobAssignment, components.Settler)].filter(
        (e) => w.get(e, components.JobAssignment).workplace === tower,
      );
      for (const post of type?.workers ?? []) {
        if (post.weaponGood === undefined) continue;
        const jobType = playedJob(sim.content, { tribe, jobType: post.jobType, weaponGood: post.weaponGood });
        const men = posted.filter((e) => systems.playedJobOf(w, sim.content, e) === jobType);
        expect(men, `tower ${tower} post of ${post.weaponGood}`).toHaveLength(post.count);
      }
    }
  }, 300_000);

  it('stands Lord Usurper at the keep as a placed person of his own body, gear and name, holding his ground', async () => {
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

    const sim = await world();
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
    expect(hexDistanceBetween(node.hx, node.hy, KEEP.x, KEEP.y)).toBeLessThan(KEEP.range);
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
