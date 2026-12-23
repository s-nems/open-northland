import { existsSync } from 'node:fs';
import { hexDistanceBetween, type LoweredMapScript, mapLobbySlots } from '@open-northland/data';
import type { LoweredScript, ScriptDocument } from '@open-northland/map-format';
import {
  components,
  type Entity,
  nodeOfPosition,
  type Simulation,
  systems,
  TICKS_PER_SECOND,
} from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { realLoweredScript, realMapPath, realMapSessionWorld, realMapWorld } from '../real-map-world.js';

/** Ragnarök, the fortress map played as a siege: a map of its own, the siege its script's rules. */
const MAP_ID = 'specjalna_forteca_ragnarok';
const AUTHORED_PLAYER_SEATS = [0, 1, 2, 3];
const VILLAGE_SEATS = [4, 5];

const shipped = (): boolean => hasRealIr() && existsSync(realMapPath(MAP_ID));

function lowered(): LoweredScript {
  const found = realLoweredScript(MAP_ID);
  if (found === null) throw new Error(`no decoded script for ${MAP_ID}`);
  return found;
}

function script(): LoweredMapScript {
  return lowered().script;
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
  /** A wave moved this early, so the run reaches it in seconds of sim time. */
  const EARLY_SECONDS = 20;
  /** Past the first rule pass on or after {@link EARLY_SECONDS}, and its men placed. */
  const PAST_EARLY_TICKS = EARLY_SECONDS * TICKS_PER_SECOND + systems.MISSION_EVALUATION_TICKS + 1;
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

  /** The script with its first wave moved to {@link EARLY_SECONDS}. */
  const earlyWave = (document: ScriptDocument): ScriptDocument => ({
    ...document,
    folders: document.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) =>
        rule.repeat || !waitsOnKeep(rule) || timerOf(rule) !== FIRST_WAVE_SECONDS
          ? rule
          : {
              ...rule,
              conditions: rule.conditions.map((c) =>
                c.kind === 'timePassed' ? { ...c, seconds: EARLY_SECONDS } : c,
              ),
            },
      ),
    })),
  });

  async function world(): Promise<Simulation> {
    const edited = realLoweredScript(MAP_ID, earlyWave);
    if (edited === null) throw new Error(`no script for ${MAP_ID}`);
    const { sim } = await realMapWorld({
      mapId: MAP_ID,
      machineSeats: [...COMPUTER_SEATS, ...FORTRESS_SIDE],
      humanSeats: [HUMAN_SEAT],
      absentSeats: [ABSENT_SEAT],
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
});
