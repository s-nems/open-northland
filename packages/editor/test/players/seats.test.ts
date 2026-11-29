import { PLAYER_COLOR_NAMES } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { openMapModel } from '../../src/model/index.js';
import { seatControl } from '../../src/players/control.js';
import { commitPlayersEdit } from '../../src/players/edit.js';
import { stanceOf } from '../../src/players/relations.js';
import {
  addSeats,
  hiddenInMenu,
  SEAT_LIMIT,
  setColour,
  setHiddenInMenu,
  setSeatName,
  setTribe,
} from '../../src/players/seats.js';
import { openedFixture } from '../fixtures/map.js';
import { heldPlan, playersScript, seatRow } from '../fixtures/players.js';

const controls = (script: ScriptDocument) => script.seats.map((entry) => seatControl(script, entry));

describe('addSeats', () => {
  it('fills the lowest free numbers in free lobby colours, hostile toward every player', () => {
    const script = playersScript({ seats: [seatRow(1, 'blue', { type: 'human' })] });
    const next = addSeats(script, 'scenario', 2);
    expect(next.seats.map(({ seat, colour, tribe }) => ({ seat, colour, tribe }))).toEqual([
      { seat: 0, colour: 'red', tribe: 'viking' },
      { seat: 1, colour: 'blue', tribe: 'viking' },
      { seat: 2, colour: 'yellow', tribe: 'viking' },
    ]);
    expect([stanceOf(next, 0, 1), stanceOf(next, 1, 0), stanceOf(next, 2, 0)]).toEqual([
      'enemy',
      'enemy',
      'enemy',
    ]);
    // The map has its person, so the new players are the computer's.
    expect(controls(next)).toEqual(['computer', 'human', 'computer']);
  });

  it('a new player at a number the map holds a program for plays it, so no program is dropped', () => {
    const script = playersScript({ seats: [seatRow(0, 'blue', { type: 'human' })], computer: [heldPlan(1)] });
    const next = addSeats(script, 'scenario', 1);
    expect(controls(next)).toEqual(['human', 'mapAi']);
    expect(next.computer).toEqual(script.computer);
  });

  it('a skirmish leaves each new player to the room; a scenario gives its first to a person', () => {
    expect(controls(addSeats(playersScript(), 'skirmish', 2))).toEqual(['room', 'room']);
    expect(controls(addSeats(playersScript(), 'scenario', 3))).toEqual(['human', 'computer', 'computer']);
  });

  it('stops at the sixteenth seat, each in its own colour, the original ten first', () => {
    const full = addSeats(playersScript(), 'skirmish', SEAT_LIMIT + 2);
    expect(full.seats.map((entry) => entry.seat)).toEqual(
      Array.from({ length: SEAT_LIMIT }, (_, seat) => seat),
    );
    expect(full.seats.map((entry) => entry.colour)).toEqual(PLAYER_COLOR_NAMES.slice(0, SEAT_LIMIT));
    expect(addSeats(full, 'skirmish', 1)).toBe(full);
  });
});

describe('seat settings', () => {
  it('a colour other players wear is shared, and a seat changes there and back alone', () => {
    const script = playersScript({ seats: [seatRow(0, 'black'), seatRow(1, 'black'), seatRow(2, 'red')] });
    const away = setColour(script, 0, 'red');
    expect(away.seats.map((entry) => entry.colour)).toEqual(['red', 'black', 'red']);
    expect(setColour(away, 0, 'black').seats.map((entry) => entry.colour)).toEqual(['black', 'black', 'red']);
  });

  it('a seat takes a colour past the original ten', () => {
    const script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] });
    expect(setColour(script, 1, 'lavender').seats.map((entry) => entry.colour)).toEqual(['blue', 'lavender']);
  });

  it('a new tribe takes the seat bans written for its former tribe and leaves the others', () => {
    const ban = (tribe: string, name: string) => ({ seat: 0, tribe, kind: 'house', name, allowed: false });
    const script = playersScript({
      seats: [seatRow(0, 'blue')],
      start: { papers: [], permissions: [ban('viking', 'barracks'), ban('frank', 'tower')], weather: [] },
    });
    expect(setTribe(script, 0, 'saracen').start.permissions.map((row) => row.tribe)).toEqual([
      'saracen',
      'frank',
    ]);
  });

  it('hiding a seat sets its flag and, on a map with a lobby table, the table hides it too', () => {
    const lobby = { offers: [], hidden: [3], fixedColours: false, unparsed: [] };
    const script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(3, 'red')], lobby });
    const hidden = setHiddenInMenu(script, 0, true);
    expect(hidden.seats[0]?.hideInMenu).toBe(true);
    expect(hidden.lobby?.hidden).toEqual([0, 3]);
    // On a map with a lobby table the table alone hides a seat, as the game reads it.
    expect(hiddenInMenu(script, 3)).toBe(true);
    const flagOnly = playersScript({ seats: [seatRow(0, 'blue', { hideInMenu: true })], lobby });
    expect(hiddenInMenu(flagOnly, 0)).toBe(false);
    expect(hiddenInMenu(playersScript({ seats: [seatRow(0, 'blue', { hideInMenu: true })] }), 0)).toBe(true);
    const shown = setHiddenInMenu(script, 3, false);
    expect([hiddenInMenu(shown, 3), shown.lobby?.hidden]).toEqual([false, []]);
  });
});

describe('setSeatName', () => {
  it('writes a named seat its text, gives an unnamed one a new text, and refuses once ids ran out', () => {
    const model = openMapModel(openedFixture().map);
    const named = setSeatName(model, null, 0, '  Osada Eryka ');
    const [script, records] = named.swaps;
    expect(script?.document === 'script' ? script.next.seats[0]?.name : null).toBe('t2');
    expect(records?.document === 'textRecords' ? records.records.get('t2')?.after : null).toEqual({
      pol: 'Osada Eryka',
    });
    expect(setSeatName(model, null, 0, '   ').swaps).toEqual([]);

    const history = createHistory();
    commitPlayersEdit(model, history, named);
    expect(history.nextUndo?.stage).toBe('players');
    const renamed = setSeatName(model, null, 0, 'Osada Olafa');
    expect(renamed.swaps.map((swap) => swap.document)).toEqual(['textRecords']);
    commitPlayersEdit(model, history, renamed);
    expect(model.main.strings.texts.t2).toEqual({ pol: 'Osada Olafa' });

    const full = {
      ...model,
      main: { ...model.main, strings: { ...model.main.strings, texts: { t999999999: {} } } },
    };
    expect(setSeatName(full, null, 1, 'Osada').refused).toBe('noFreeId');
  });
});
