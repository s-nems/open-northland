import type { LoweredMapScript } from '@open-northland/data';
import type { SessionSeat } from '@open-northland/lockstep';
import { describe, expect, it } from 'vitest';
import { flowOf, seatFlows } from '../../../src/game/match/seat-flows.js';
import { loweredScript } from '../../support/lowered-script.js';

/** What the script will hand a re-tribed seat, read before the world is built. */

const VIKING = 1;
const FRANK = 2;
const SARACEN = 4;
const WERESNAKE = 5;
const PERSON = 0;
const CHANGE = { seat: PERSON, authored: VIKING, chosen: SARACEN };

const human = (player: number, tribe?: number): SessionSeat => ({
  player,
  mode: 'human',
  color: player,
  ...(tribe === undefined ? {} : { tribe }),
});
const mapAi = (player: number): SessionSeat => ({ ...human(player), mode: 'map-ai' });

const line = (...values: (string | number)[]) => ({ key: 'result', values: values.map(String) });

function script(...results: ReturnType<typeof line>[]): LoweredMapScript {
  return loweredScript({
    players: [
      { player: 0, type: 'human', tribeId: VIKING, colorId: 0 },
      { player: 1, type: 'ai', tribeId: WERESNAKE, colorId: 1 },
      { player: 2, type: 'human', tribeId: FRANK, colorId: 2 },
      ...[3, 4, 5, 6].map((player) => ({ player, type: 'ai', tribeId: VIKING, colorId: player })),
      { player: 7, type: 'ai', tribeId: FRANK, colorId: 7 },
    ],
    missions: [{ goals: [{ key: 'goal', values: ['True'] }], results }],
  });
}

/** Seat 2 and seat 5 are other people's; seat 3 is a map AI, seat 4 an idle seat, seat 6 a computer. */
const SEATS: readonly SessionSeat[] = [
  human(0, SARACEN),
  human(2),
  mapAi(3),
  { ...human(4), mode: 'idle' },
  human(5),
  { ...human(6, VIKING), mode: 'computer' },
];

describe('seatFlows', () => {
  it("follows whole seats through chains, leaving another person's seat and seats handed elsewhere", () => {
    const flows = seatFlows(
      { seats: SEATS },
      script(
        line('ChangePlayerPlayerId', 3, 4),
        line('ChangePlayerPlayerId', 4, 0),
        line('ChangePlayerPlayerId', 5, 0),
        line('ChangePlayerPlayerId', 6, 2),
      ),
    );
    expect([...flows.seats.keys()].sort()).toEqual([0, 3, 4]);
    expect(flowOf(flows, 'human', { owner: 3 }, VIKING)).toEqual(CHANGE);
    expect(flowOf(flows, 'house', { owner: 5 }, VIKING)).toBeUndefined();
    expect(flowOf(flows, 'vehicle', { owner: 6 }, VIKING)).toBeUndefined();
  });

  it("accepts a map's custom people as a re-tribed civilization", () => {
    const CUSTOM = 9001;
    const customScript = loweredScript({
      players: [{ player: 0, type: 'human', tribeId: CUSTOM, colorId: 0 }],
      missions: [{ goals: [{ key: 'goal', values: ['True'] }], results: [] }],
    });
    const customRows = [
      { typeId: VIKING, kind: 'civilization' },
      { typeId: CUSTOM, kind: 'civilization' },
      { typeId: WERESNAKE, kind: 'monster' },
    ];
    const flows = seatFlows({ seats: [human(0, SARACEN)] }, customScript as LoweredMapScript, customRows);
    expect(flows.changes.get(0)).toEqual({ seat: 0, authored: CUSTOM, chosen: SARACEN });
    expect(
      seatFlows({ seats: [human(0, CUSTOM)] }, customScript as LoweredMapScript, customRows).changes.get(0),
    ).toBeUndefined();
    expect(
      seatFlows(
        { seats: [human(0, SARACEN)] },
        customScript as LoweredMapScript,
        customRows.map((row) => (row.typeId === CUSTOM ? { ...row, kind: 'monster' } : row)),
      ).changes.size,
    ).toBe(0);
  });

  it('hands ids to the seat and to a seat that reaches it, and follows vehicle renumbering', () => {
    const flows = seatFlows(
      { seats: SEATS },
      script(
        line('ChangeHumanPlayerId', 7, 0),
        line('ChangeHumanPlayerId', 8, 4),
        line('ChangePlayerPlayerId', 4, 0),
        line('ChangeHousesPlayerId', 9, 0),
        line('ChangeMissionIdOfVehicles', 5, 11),
        line('ChangeVehiclesPlayerId', 11, 0),
        line('ChangeHumanPlayerId', 12, 6),
      ),
    );
    expect(flowOf(flows, 'human', { owner: 6, missionId: 7 }, VIKING)).toEqual(CHANGE);
    expect(flowOf(flows, 'human', { owner: 6, missionId: 8 }, VIKING)).toEqual(CHANGE);
    expect(flowOf(flows, 'house', { owner: 6, missionId: 9 }, VIKING)).toEqual(CHANGE);
    expect(flowOf(flows, 'human', { owner: 6, missionId: 9 }, VIKING)).toBeUndefined();
    expect(flowOf(flows, 'vehicle', { owner: 6, missionId: 5 }, VIKING)).toEqual(CHANGE);
    expect(flowOf(flows, 'human', { owner: 6, missionId: 12 }, VIKING)).toBeUndefined();
    // Seat 2 is another person's: its things move only when a handover delivers them.
    expect(flowOf(flows, 'human', { owner: 2, missionId: 7 }, VIKING)).toBeUndefined();
  });

  it("hands what stands in an area, and a seat's humans stamped there with a handed id", () => {
    const flows = seatFlows(
      { seats: SEATS },
      script(
        line('ChangeHumanObjectIdInArea', 3, 10, 10, 2, 13),
        line('ChangeHumanPlayerId', 13, 0),
        line('ChangePlayerIdInArea', 6, 0, 40, 40, 3),
        line('ChangeMissionIdOfPlayer', 4, 14),
        line('ChangeHumanPlayerId', 14, 0),
      ),
    );
    expect(flowOf(flows, 'human', { owner: 3, at: { hx: 10, hy: 11 } }, VIKING)).toEqual(CHANGE);
    expect(flowOf(flows, 'human', { owner: 3, at: { hx: 30, hy: 30 } }, VIKING)).toBeUndefined();
    expect(flowOf(flows, 'house', { owner: 3, at: { hx: 10, hy: 10 } }, VIKING)).toBeUndefined();
    expect(flowOf(flows, 'house', { owner: 6, at: { hx: 41, hy: 40 } }, VIKING)).toEqual(CHANGE);
    expect(flowOf(flows, 'vehicle', { owner: 6, at: { hx: 50, hy: 40 } }, VIKING)).toBeUndefined();
    expect(flowOf(flows, 'human', { owner: 4, at: { hx: 90, hy: 90 } }, VIKING)).toEqual(CHANGE);
  });

  it('stages nothing for an area that moves, which has no place before the game', () => {
    const authored = script(line('ChangePlayerIdInArea', 6, 0, 40, 40, 3));
    const follows = {
      at: [{ params: ['point'], kind: 'group', group: 9, groupKind: 'people' }],
    } as const;
    const missions = authored.missions.map((mission) => ({
      ...mission,
      results: mission.results.map((op) => ({ ...op, ...follows })),
    }));
    const flows = seatFlows({ seats: SEATS }, { ...authored, missions } as LoweredMapScript);
    expect(flowOf(flows, 'house', { owner: 6, at: { hx: 41, hy: 40 } }, VIKING)).toBeUndefined();
  });

  it("hands each thing to the first re-tribed seat of its own people, a computer seat's included", () => {
    const BYZANTINE = 3;
    const computer = (player: number, tribe: number): SessionSeat => ({
      ...human(player, tribe),
      mode: 'computer',
    });
    const flows = seatFlows(
      { seats: [human(0, SARACEN), mapAi(3), computer(6, FRANK), computer(7, BYZANTINE)] },
      script(
        line('ChangeHumanPlayerId', 20, 6),
        line('ChangeHumanPlayerId', 20, 0),
        line('ChangeHumanPlayerId', 20, 7),
        line('ChangeVehiclesPlayerId', 21, 0),
      ),
    );
    const sixth = { seat: 6, authored: VIKING, chosen: FRANK };
    const seventh = { seat: 7, authored: FRANK, chosen: BYZANTINE };
    expect(flowOf(flows, 'human', { owner: 3, missionId: 20 }, VIKING)).toEqual(sixth);
    expect(flowOf(flows, 'human', { owner: 3, missionId: 20 }, FRANK)).toEqual(seventh);
    // Seat 7's own franks follow its choice; a viking ship it holds follows the seat it is handed to.
    expect(flowOf(flows, 'vehicle', { owner: 7, missionId: 21 }, FRANK)).toEqual(seventh);
    expect(flowOf(flows, 'vehicle', { owner: 7, missionId: 21 }, VIKING)).toEqual(CHANGE);
  });
});
