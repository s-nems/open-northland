import { components, hexNeighboursOf, systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { realLoweredScript, realMapWorld } from '../real-map-world.js';

/**
 * The capture-the-flag map played by its own rules: an enemy standing at a seat's flag lays the
 * construction sign there, a seat loses once a sign stands at all five of its flags, and the seat that
 * took every other seat's flags wins.
 */

const MAP = 'multiplayer_204_special_cap_the_flag';
const SEATS = [0, 1, 2, 3, 4, 5];
/** The map's computer seat, the trader the seats pay tributes to. */
const TRADER = 6;
const WINNER = 1;
const FLAGS_PER_SEAT = 5;
/** Enough passes for 25 captures and five losses: each shows a briefing page, which ends its pass. */
const PASSES = 40;

describe.runIf(hasRealIr())('the capture-the-flag map', () => {
  it('lets the seat that took every flag win, each seat losing as its last flag falls', async () => {
    const lowered = realLoweredScript(MAP);
    if (lowered === null) throw new Error(`${MAP} ships no script`);
    const rules = lowered.script.missions;
    const ruleNamed = (label: string): number => {
      const index = rules.findIndex((rule) => rule.debugName === label);
      if (index < 0) throw new Error(`${MAP} has no rule ${label}`);
      return index;
    };
    const { sim, ir } = await realMapWorld({ mapId: MAP, machineSeats: [TRADER], humanSeats: SEATS });
    const civilian = ir.jobs?.find((job) => job.id === 'civilian')?.typeId;
    const viking = ir.tribes?.find((tribe) => tribe.id === 'viking')?.typeId;
    if (civilian === undefined || viking === undefined) throw new Error('no civilian viking in the content');
    const losers = SEATS.filter((seat) => seat !== WINNER);
    // A capture rule holds while the winner has someone within one point of the flag.
    for (const seat of losers) {
      for (let flag = 1; flag <= FLAGS_PER_SEAT; flag++) {
        const [stand] = rules[ruleNamed(`P${seat}_${flag}`)]?.goals ?? [];
        const at = stand?.opcode === 'FindPosByPlayersMapMoveable' ? stand.point : undefined;
        if (at === undefined) throw new Error(`P${seat}_${flag} names no flag`);
        for (const node of [at, ...hexNeighboursOf(at.hx, at.hy)])
          sim.enqueueSetup({
            kind: 'spawnSettler',
            jobType: civilian,
            tribe: viking,
            x: node.hx,
            y: node.hy,
            owner: WINNER,
          });
      }
    }
    sim.run(systems.MISSION_EVALUATION_TICKS * PASSES);

    const fired = (label: string) => components.missionRecords(sim.world)[ruleNamed(label)]?.fireCount ?? 0;
    expect(losers.map((seat) => fired(`Lost P${seat}`))).toEqual(losers.map(() => 1));
    expect([fired(`Lost P${WINNER}`), fired(`WonP${WINNER}`)]).toEqual([0, 1]);
    expect(SEATS.map((seat) => sim.matchOutcome(seat))).toEqual(
      SEATS.map((seat) => (seat === WINNER ? 'victory' : 'defeat')),
    );
  });
});
