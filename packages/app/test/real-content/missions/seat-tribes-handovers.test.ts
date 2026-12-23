import { existsSync } from 'node:fs';
import type { ContentIr } from '@open-northland/content/ir/rows';
import {
  isCivilizationTribe,
  type LoweredMapScript,
  type MissionResult,
  mapLobbySlots,
} from '@open-northland/data';
import { components, type Entity, type SimEvent, systems } from '@open-northland/sim';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';
import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest, rawIrUnderTest, servedStem, servedTerrain } from '../helpers.js';
import { realLoweredScript, realMapPath } from '../real-map-world.js';

/**
 * A map whose script hands things between seats, played with its human seats on another civilization: once
 * its spawn, id-stamping and handover lines have all run, the world build has already moved everything that
 * reached a seat, so the handover safety net never fires and no settler of the seat's authored people
 * (heroes aside) is left in it.
 */

const VIKING = 1;
const BYZANTINE = 3;
const SEED = 7;
/** The script loads on the first tick and runs its forced mission in that pass; one more settles it. */
const FORCED_TICKS = 2;
/** The seats re-tribed at once: the person's and one computer seat, where the map has a second one. */
const RETRIBED_SEATS = 2;

/** Two small maps that between them hand over a whole seat, an area and a group by its id. */
const HANDOVER_MAPS: readonly string[] = [
  servedStem('singleplayer_02_03', 's1'),
  servedStem('saga-campaign_04_02', 's2'),
];

const SPAWNS = new Set(['SetHuman', 'SetHumanX', 'SetVehicle', 'SetHouse']);
const STAMPS = new Set([
  'ChangeHumanObjectIdInArea',
  'ChangeMissionIdOfHumanInRange',
  'ChangeMissionIdOfPlayer',
  'ChangeMissionIdOfVehicles',
  'ChangeMissionIdOfVehiclesInRange',
  'ChangeMissionIdOfPlayersVehiclesOnContinent',
]);
const HANDOVERS = new Set([
  'ChangePlayerPlayerId',
  'ChangePlayerIdInArea',
  'ChangeHumanPlayerId',
  'ChangeHousesPlayerId',
  'ChangeVehiclesPlayerId',
]);

function linesOf(script: LoweredMapScript, opcodes: ReadonlySet<string>): MissionResult[] {
  return script.missions.flatMap((mission) => mission.results.filter((line) => opcodes.has(line.opcode)));
}

/** The script with its own missions idle and one mission that runs every spawn, then every id stamp,
 *  then every handover, in authored order. */
function forcedScript(script: LoweredMapScript): LoweredMapScript {
  const forced = {
    debugName: 'forced handovers',
    other: [],
    active: true,
    goals: [{ opcode: 'True' as const }],
    results: [...linesOf(script, SPAWNS), ...linesOf(script, STAMPS), ...linesOf(script, HANDOVERS)],
  };
  return {
    ...script,
    missions: [...script.missions.map((mission) => ({ ...mission, active: false })), forced],
  };
}

const otherPeople = (tribe: number): number => (tribe === BYZANTINE ? VIKING : BYZANTINE);

describe.runIf(hasRealIr())('a seat played as another civilization through its handovers', () => {
  it.each(HANDOVER_MAPS.filter((mapId) => existsSync(realMapPath(mapId))))(
    '%s moves everything handed to a re-tribed seat at world build',
    async (mapId) => {
      const ir = rawIrUnderTest() as ContentIr;
      const { merge } = await loadContentUnderTest();
      const lowered = realLoweredScript(mapId);
      if (lowered === null) throw new Error(`${mapId}: the script document does not lower`);
      const { script, entities } = lowered;
      const slots = mapLobbySlots(script);
      const authored = new Map(slots.map((slot) => [slot.player, slot.tribeId]));
      const retribed = slots
        .filter((slot) => slot.claimable && isCivilizationTribe(slot.tribeId))
        .slice(0, RETRIBED_SEATS)
        .map((slot) => [slot.player, otherPeople(slot.tribeId)] as const);
      const [person, ...computers] = retribed.map(([seat]) => seat);
      if (person === undefined) throw new Error(`${mapId} has no claimable civilization seat`);
      const params = new URLSearchParams(
        `map=${mapId}&player=${person}&seed=${SEED}` +
          `&tribes=${retribed.map(([seat, chosen]) => `${seat}:${chosen}`).join(',')}` +
          (computers.length > 0 ? `&computer=${computers.join(',')}` : ''),
      );
      const { sim } = buildMapWorldFromInputs({
        map: servedTerrain(mapId),
        ir,
        script: forcedScript(script),
        entities,
        content: merge.content,
        session: mapSession(params, slots),
        missions: true,
        save: null,
      });
      const corrected: SimEvent[] = [];
      for (let tick = 0; tick < FORCED_TICKS; tick++) {
        sim.run(1);
        corrected.push(...sim.events.current().filter((event) => event.kind === 'missionSeatTribeCorrected'));
      }
      expect(corrected).toEqual([]);

      // Houses are left out: a type the chosen people do not draw keeps its tribe by design.
      const { Owner, Person, Settler, Vehicle } = components;
      for (const [seat] of retribed) {
        const owned = (e: Entity) => sim.world.get(e, Owner).player === seat;
        const people = authored.get(seat);
        const settlersLeft = [...sim.world.query(Person, Settler, Owner)].filter(
          (e) =>
            owned(e) &&
            sim.world.get(e, Settler).tribe === people &&
            !systems.isHeroJob(merge.content, sim.world.get(e, Settler).jobType),
        );
        const vehiclesLeft = [...sim.world.query(Vehicle, Owner)].filter(
          (e) => owned(e) && sim.world.get(e, Vehicle).tribe === people,
        );
        expect({ seat, settlersLeft, vehiclesLeft }).toEqual({ seat, settlersLeft: [], vehiclesLeft: [] });
      }
    },
  );
});
