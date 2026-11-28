import { existsSync } from 'node:fs';
import { MISSION_BEHAVIOUR, NO_PEOPLE_TRIBE } from '@open-northland/data';
import { ofNoPeople } from '@open-northland/data/map-format';
import { components } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { realMapPath, realMapWorld } from '../real-map-world.js';
import { servedScript } from './served-documents.js';

const { Owner, Settler, hasMissionBehaviour } = components;

/** The map whose seats each keep a man of no people by their headquarters through the opening duel. */
const OASIS = 'oasis_o_plenty';
/** Its human seats. */
const OASIS_SEATS = [0, 1, 2, 3, 4, 5];

describe.runIf(hasRealIr() && existsSync(realMapPath(OASIS)))("a map's men of no people", () => {
  it("stores each seat's blank-named man and places him in tribe 0, unharmable as the line says", async () => {
    const stored = servedScript(OASIS).document.units.filter(
      (unit) => unit.kind === 'person' && ofNoPeople(unit.tribe, unit.job),
    );
    expect(stored.map((unit) => unit.seat)).toEqual(OASIS_SEATS);

    const { sim } = await realMapWorld({ mapId: OASIS, machineSeats: [], missions: false });
    const placed = [...sim.world.query(Settler, Owner)].filter(
      (e) => sim.world.get(e, Settler).tribe === NO_PEOPLE_TRIBE,
    );
    expect(placed.map((e) => sim.world.get(e, Owner).player).sort((a, b) => a - b)).toEqual(OASIS_SEATS);
    expect(placed.every((e) => hasMissionBehaviour(sim.world, e, MISSION_BEHAVIOUR.INVULNERABLE))).toBe(true);
  });
});
