import { mapLobbySlots } from '@open-northland/data';
import { type LoweringRows, lowerScript, type ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  type MapKind,
  reopenedControl,
  type SeatControl,
  seatControl,
  setControl,
} from '../../src/players/control.js';
import { heldPlan, playersScript, seatRow } from '../fixtures/players.js';

const ROWS: LoweringRows = { tribes: [{ typeId: 1, id: 'viking' }] };

/** The script's seat 1 as FORMAT.md's "Written as" column names its fields. */
function written(script: ScriptDocument) {
  const seat = script.seats.find((entry) => entry.seat === 1);
  return {
    type: seat?.type,
    offers: script.lobby?.offers.find((offer) => offer.seat === 1)?.allowed ?? null,
    plan: script.computer.some((row) => row.seat === 1),
  };
}

/** What the game's lobby shows for seat 1 once the script is lowered: a person's seat, one a person
 *  may take that the computer plays when nobody does and the room may leave empty, one reserved for the
 *  map's computer („AI mapy”), or none. */
function lobbyShows(script: ScriptDocument) {
  const slot = mapLobbySlots(lowerScript(script, ROWS).script).find((row) => row.player === 1);
  if (slot === undefined || slot.type === 'none') return 'absent';
  if (!slot.claimable) return slot.aiAllowed ? 'mapAi' : 'idle';
  return slot.type === 'ai' && slot.aiAllowed && slot.noneAllowed ? 'room' : 'person';
}

const twoSeats = (fields: Readonly<Record<string, unknown>> = {}) =>
  playersScript({ seats: [seatRow(0, 'blue', { type: 'human' }), seatRow(1, 'red')], ...fields });

describe('setControl', () => {
  it('writes each control as FORMAT.md says, and the lobby then shows the seat as designed', () => {
    const cases: readonly [MapKind, SeatControl, ReturnType<typeof written>, string][] = [
      ['scenario', 'human', { type: 'human', offers: null, plan: false }, 'person'],
      ['scenario', 'computer', { type: 'computer', offers: null, plan: false }, 'mapAi'],
      ['skirmish', 'computer', { type: 'computer', offers: ['computer'], plan: false }, 'mapAi'],
      ['scenario', 'mapAi', { type: 'computer', offers: null, plan: true }, 'mapAi'],
      ['skirmish', 'mapAi', { type: 'computer', offers: ['computer'], plan: true }, 'mapAi'],
      ['skirmish', 'room', { type: 'computer', offers: ['human', 'computer', 'none'], plan: false }, 'room'],
      ['scenario', 'closed', { type: 'none', offers: null, plan: false }, 'absent'],
    ];
    for (const [kind, control, fields, shows] of cases) {
      // From a seat that reads otherwise, so every control writes something.
      const from = control === 'closed' ? 'computer' : 'closed';
      const start = setControl(twoSeats(), kind, 1, from).script;
      const next = setControl(start, kind, 1, control).script;
      expect({ kind, control, ...written(next) }).toEqual({ kind, control, ...fields });
      expect({ kind, control, shows: lobbyShows(next) }).toEqual({ kind, control, shows });
      expect(seatControl(next, next.seats[1] as ScriptDocument['seats'][number])).toBe(control);
    }
  });

  it('reads a converted seat by the first row of the format order it matches', () => {
    const script = playersScript({
      seats: [
        seatRow(0, 'blue', { type: 'human' }),
        seatRow(1, 'red', { type: 'human' }),
        seatRow(2, 'yellow', { type: 'human' }),
        seatRow(3, 'cyan'),
        seatRow(4, 'green'),
        seatRow(5, 'purple', { type: 'none' }),
      ],
      lobby: {
        offers: [
          { seat: 1, allowed: ['human'] },
          { seat: 2, allowed: ['human', 'none'] },
          { seat: 4, allowed: ['human', 'computer', 'none'] },
          { seat: 5, allowed: ['human', 'computer', 'none'] },
        ],
        hidden: [],
        fixedColours: false,
        unparsed: [],
      },
      computer: [heldPlan(0), heldPlan(3), heldPlan(4)],
    });
    expect(script.seats.map((entry) => seatControl(script, entry))).toEqual([
      'human',
      'human',
      'room',
      'mapAi',
      'room',
      'closed',
    ]);
  });

  it('closing keeps the lobby row and the plan, so reopening reads the control back from them', () => {
    const room = setControl(twoSeats(), 'skirmish', 1, 'room').script;
    const closedRoom = setControl(room, 'skirmish', 1, 'closed').script;
    expect(closedRoom.lobby).toEqual(room.lobby);
    expect(reopenedControl(closedRoom, 1)).toBe('room');

    const planned = setControl(twoSeats({ computer: [heldPlan(1)] }), 'scenario', 1, 'mapAi').script;
    const closedPlan = setControl(planned, 'scenario', 1, 'closed').script;
    expect(closedPlan.computer).toEqual(planned.computer);
    expect(reopenedControl(closedPlan, 1)).toBe('mapAi');
    expect(reopenedControl(setControl(twoSeats(), 'scenario', 1, 'closed').script, 1)).toBe('computer');
  });

  it('a scenario keeps one person: the former person goes to the computer and keeps its plan', () => {
    const script = twoSeats({ computer: [heldPlan(0)] });
    const change = setControl(script, 'scenario', 1, 'human');
    expect(change.demoted).toEqual([0]);
    expect(change.script.seats.map((entry) => seatControl(change.script, entry))).toEqual(['mapAi', 'human']);
  });

  it('„Komputer” takes a plan away and says which, and an unchanged control writes nothing', () => {
    const script = twoSeats({ computer: [heldPlan(1)] });
    const change = setControl(script, 'scenario', 1, 'computer');
    expect(change.removedPlan).toEqual(script.computer[0]);
    expect(change.script.computer).toEqual([]);
    expect(setControl(change.script, 'scenario', 1, 'computer').script).toBe(change.script);
  });
});
