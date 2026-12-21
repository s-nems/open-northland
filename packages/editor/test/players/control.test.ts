import { mapLobbySlots } from '@open-northland/data';
import { type LoweringRows, lowerScript, type ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  isBlankPlan,
  type MapKind,
  reopenedControl,
  reopenSeat,
  roomOffers,
  scopeKind,
  seatControl,
  setControl,
  setRoomOffers,
  shownControl,
  type WrittenControl,
} from '../../src/players/control.js';
import { addSeats } from '../../src/players/seats.js';
import { heldPlan, playersScript, seatRow } from '../fixtures/players.js';

const ROWS: LoweringRows = { tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' }] };

/** The script's seat 1 as MAP-FORMAT.md's "Written as" column names its fields. */
function written(script: ScriptDocument) {
  const seat = script.seats.find((entry) => entry.seat === 1);
  return {
    stored: seat?.control,
    offers: script.lobby?.offers.find((offer) => offer.seat === 1)?.allowed ?? null,
    plan: script.computer.some((row) => row.seat === 1),
  };
}

/** What the game's lobby shows for seat 1 once the script is lowered: a person's seat, one a person
 *  may take that the computer plays when nobody does and the room may leave empty, one reserved for the
 *  map's computer („AI mapy”), or none. */
/** `script` as the game reads it, its lobby table read as an editor skirmish's, whose listing names
 *  multiplayer exactly when the table is there. */
const lowered = (script: ScriptDocument) =>
  lowerScript(script, ROWS, { multiplayer: script.lobby !== undefined }).script;

function lobbyShows(script: ScriptDocument) {
  const slot = mapLobbySlots(lowered(script)).find((row) => row.player === 1);
  if (slot === undefined || slot.type === 'none') return 'absent';
  if (!slot.claimable) return slot.aiAllowed ? 'mapAi' : 'idle';
  return slot.type === 'ai' && slot.aiAllowed && slot.noneAllowed ? 'room' : 'person';
}

const twoSeats = (fields: Readonly<Record<string, unknown>> = {}) =>
  playersScript({ seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')], ...fields });

describe('setControl', () => {
  it('writes each control as MAP-FORMAT.md says, and the lobby then shows the seat as designed', () => {
    const cases: readonly [MapKind, WrittenControl, ReturnType<typeof written>, string][] = [
      ['scenario', 'human', { stored: 'human', offers: null, plan: false }, 'person'],
      ['scenario', 'computer', { stored: 'computer', offers: null, plan: false }, 'mapAi'],
      ['skirmish', 'computer', { stored: 'computer', offers: ['computer'], plan: false }, 'mapAi'],
      ['scenario', 'mapAi', { stored: 'computer', offers: null, plan: true }, 'mapAi'],
      ['skirmish', 'mapAi', { stored: 'computer', offers: ['computer'], plan: true }, 'mapAi'],
      [
        'skirmish',
        'room',
        { stored: 'computer', offers: ['human', 'computer', 'none'], plan: false },
        'room',
      ],
      ['scenario', 'closed', { stored: 'none', offers: null, plan: false }, 'absent'],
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
        seatRow(0, 'blue', { control: 'human' }),
        seatRow(1, 'red', { control: 'human' }),
        seatRow(2, 'yellow', { control: 'human' }),
        seatRow(3, 'cyan'),
        seatRow(4, 'green'),
        seatRow(5, 'purple', { control: 'none' }),
        seatRow(6, 'grey'),
      ],
      lobby: {
        offers: [
          { seat: 1, allowed: ['human'] },
          { seat: 2, allowed: ['human', 'none'] },
          { seat: 4, allowed: ['human', 'computer', 'none'] },
          { seat: 5, allowed: ['human', 'computer', 'none'] },
          { seat: 6, allowed: ['none'] },
        ],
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
      // No person may take it and the computer may not play it: the lobby leaves it idle.
      'idle',
    ]);
  });

  it('reopening gives back the type alone, so a converted seat reads by its row and plan as before', () => {
    const lobby = {
      offers: [
        { seat: 1, allowed: ['human'] },
        { seat: 2, allowed: ['human', 'none'] },
      ],
    };
    const script = playersScript({
      seats: [
        seatRow(0, 'blue'),
        seatRow(1, 'red', { control: 'human' }),
        seatRow(2, 'yellow', { control: 'human' }),
      ],
      lobby,
      computer: [heldPlan(0)],
    });
    for (const seat of [0, 1, 2]) {
      const entry = script.seats[seat];
      if (entry === undefined || entry.control === 'none') throw new Error('fixture seat');
      const closed = setControl(script, 'skirmish', seat, 'closed').script;
      expect({ seat, reads: reopenedControl(closed, seat, entry.control) }).toEqual({
        seat,
        reads: seatControl(script, entry),
      });
      expect(reopenSeat(closed, 'skirmish', seat, entry.control).script).toEqual(script);
    }
  });

  it('a seat closed before the session reopens as the computer, read by the row and plan it kept', () => {
    const script = playersScript({
      seats: [
        seatRow(0, 'blue', { control: 'none' }),
        seatRow(1, 'red', { control: 'none' }),
        seatRow(2, 'yellow', { control: 'none' }),
      ],
      lobby: {
        offers: [{ seat: 1, allowed: ['human', 'none'] }],
      },
      computer: [heldPlan(0)],
    });
    expect([0, 1, 2].map((seat) => reopenedControl(script, seat, 'computer'))).toEqual([
      'mapAi',
      'room',
      'computer',
    ]);
  });

  it("drops a lobby table an earlier build left in a scenario's scope, and keeps a skirmish's", () => {
    const stray = twoSeats({ lobby: { offers: [{ seat: 1, allowed: ['computer'] }] } });
    expect(setControl(stray, 'scenario', 1, 'closed').script.lobby).toBeUndefined();
    expect(setControl(stray, 'skirmish', 1, 'closed').script.lobby).toEqual(stray.lobby);
  });

  it('a person given back on a scenario turns the other person over to the computer', () => {
    const script = twoSeats();
    const closed = setControl(
      setControl(script, 'scenario', 0, 'closed').script,
      'scenario',
      1,
      'human',
    ).script;
    const change = reopenSeat(closed, 'scenario', 0, 'human');
    expect(change.demoted).toEqual([1]);
    expect(change.script.seats.map((entry) => seatControl(change.script, entry))).toEqual([
      'human',
      'computer',
    ]);
  });

  it('a seat that reads as a person once given back turns the other person over, whatever its type', () => {
    const script = playersScript({
      seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red', { control: 'none' })],
      lobby: { offers: [{ seat: 1, allowed: ['human'] }] },
    });
    const change = reopenSeat(script, 'scenario', 1, 'computer');
    expect(change.demoted).toEqual([0]);
    expect(change.script.seats.map((entry) => seatControl(change.script, entry))).toEqual([
      'computer',
      'human',
    ]);
  });

  it('a scenario keeps one person: the former person goes to the computer and keeps its plan', () => {
    const script = twoSeats({ computer: [heldPlan(0)] });
    const change = setControl(script, 'scenario', 1, 'human');
    expect(change.demoted).toEqual([0]);
    expect(change.script.seats.map((entry) => seatControl(change.script, entry))).toEqual(['mapAi', 'human']);
  });

  it('a plan with only a switch set holds something, so taking it away is not silent', () => {
    expect(isBlankPlan({ ...heldPlan(1), conditions: [] })).toBe(true);
    expect(isBlankPlan({ ...heldPlan(1), conditions: [], planOnly: true })).toBe(false);
  });

  it('„Komputer” takes a plan away and says which, and an unchanged control writes nothing', () => {
    const script = twoSeats({ computer: [heldPlan(1)] });
    const change = setControl(script, 'scenario', 1, 'computer');
    expect(change.removedPlan).toEqual(script.computer[0]);
    expect(change.script.computer).toEqual([]);
    expect(setControl(change.script, 'scenario', 1, 'computer').script).toBe(change.script);
  });
});

describe('scopeKind', () => {
  it('writes a skirmish sub-map’s seats as a scenario’s, so no lobby table lands off the main script', () => {
    const kind = scopeKind('skirmish', 's1');
    expect(kind).toBe('scenario');
    expect(addSeats(playersScript({ seats: [] }), kind, 2).lobby).toBeUndefined();
    expect(addSeats(playersScript({ seats: [] }), scopeKind('skirmish', null), 1).lobby).toBeDefined();
  });
});

describe('setRoomOffers', () => {
  /** What the lobby lets the room do with seat 1 when nobody takes it, once the script is lowered. */
  const lobbyLets = (script: ScriptDocument) => {
    const slot = mapLobbySlots(lowered(script)).find((row) => row.player === 1);
    return {
      claimable: slot?.claimable,
      computer: slot?.aiAllowed,
      empty: slot?.noneAllowed,
      idle: slot?.noIdle !== true,
    };
  };
  const roomSeat = () => setControl(twoSeats(), 'skirmish', 1, 'room').script;
  const seatOne = (script: ScriptDocument) => script.seats[1] as ScriptDocument['seats'][number];

  it('writes every combination the lobby honours, and each stays the room’s choice on a skirmish', () => {
    for (const computer of [true, false])
      for (const empty of [true, false])
        for (const idle of [true, false]) {
          const next = setRoomOffers(roomSeat(), 1, { computer, empty, idle });
          // A seat neither the computer plays nor the room leaves out keeps idling.
          const kept = { computer, empty, idle: idle || !(computer || empty) };
          expect(lobbyLets(next)).toEqual({ claimable: true, ...kept });
          expect(roomOffers(next, seatOne(next))).toEqual(kept);
          expect(shownControl(next, 'skirmish', seatOne(next))).toBe('room');
        }
  });

  it('lets idle back when the last other offer goes', () => {
    const absentOnly = setRoomOffers(roomSeat(), 1, { computer: false, empty: true, idle: false });
    expect(absentOnly.lobby?.offers).toEqual([{ seat: 1, allowed: ['human', 'none'], noIdle: true }]);
    const personOnly = setRoomOffers(absentOnly, 1, { computer: false, empty: false, idle: false });
    expect(personOnly.lobby?.offers).toEqual([{ seat: 1, allowed: ['human'] }]);
  });

  it('leaves a seat no person may take as it is, and an unchanged choice writes nothing', () => {
    const computer = setControl(twoSeats(), 'skirmish', 1, 'computer').script;
    expect(roomOffers(computer, seatOne(computer))).toBeNull();
    expect(setRoomOffers(computer, 1, { computer: true, empty: false, idle: true })).toBe(computer);
    const room = roomSeat();
    expect(setRoomOffers(room, 1, { computer: true, empty: true, idle: true })).toBe(room);
  });
});
