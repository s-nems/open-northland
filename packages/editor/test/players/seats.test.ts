import { PLAYER_COLOR_NAMES, peopleIndex } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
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
  setColor,
  setHiddenInMenu,
  setSeatName,
  setTribe,
} from '../../src/players/seats.js';
import { openedFixture } from '../fixtures/map.js';
import { PEOPLE_TABLE } from '../fixtures/people.js';
import { heldPlan, playersScript, seatRow } from '../fixtures/players.js';

const controls = (script: ScriptDocument) => script.seats.map((entry) => seatControl(script, entry));

describe('addSeats', () => {
  it('fills the lowest free numbers in free lobby colours, hostile toward every player', () => {
    const script = playersScript({ seats: [seatRow(1, 'blue', { control: 'human' })] });
    const next = addSeats(script, 'scenario', 2);
    expect(next.seats.map(({ seat, color, tribe }) => ({ seat, color, tribe }))).toEqual([
      { seat: 0, color: 'red', tribe: 'viking' },
      { seat: 1, color: 'blue', tribe: 'viking' },
      { seat: 2, color: 'yellow', tribe: 'viking' },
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
    const script = playersScript({
      seats: [seatRow(0, 'blue', { control: 'human' })],
      computer: [heldPlan(1)],
    });
    const next = addSeats(script, 'scenario', 1);
    expect(controls(next)).toEqual(['human', 'mapAi']);
    expect(next.computer).toEqual(script.computer);
  });

  it('a skirmish leaves each new player to the room; a scenario gives its first to a person', () => {
    expect(controls(addSeats(playersScript(), 'skirmish', 2))).toEqual(['room', 'room']);
    expect(controls(addSeats(playersScript(), 'scenario', 3))).toEqual(['human', 'computer', 'computer']);
  });

  it('stops at the sixteenth seat, each in its own color, the original ten first', () => {
    const full = addSeats(playersScript(), 'skirmish', SEAT_LIMIT + 2);
    expect(full.seats.map((entry) => entry.seat)).toEqual(
      Array.from({ length: SEAT_LIMIT }, (_, seat) => seat),
    );
    expect(full.seats.map((entry) => entry.color)).toEqual(PLAYER_COLOR_NAMES.slice(0, SEAT_LIMIT));
    expect(addSeats(full, 'skirmish', 1)).toBe(full);
  });
});

describe('seat settings', () => {
  it('a colour other players wear is shared, and a seat changes there and back alone', () => {
    const script = playersScript({ seats: [seatRow(0, 'black'), seatRow(1, 'black'), seatRow(2, 'red')] });
    const away = setColor(script, 0, 'red');
    expect(away.seats.map((entry) => entry.color)).toEqual(['red', 'black', 'red']);
    expect(setColor(away, 0, 'black').seats.map((entry) => entry.color)).toEqual(['black', 'black', 'red']);
  });

  it('a seat takes a colour past the original ten', () => {
    const script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')] });
    expect(setColor(script, 1, 'lavender').seats.map((entry) => entry.color)).toEqual(['blue', 'lavender']);
  });

  const at = { hx: 2, hy: 2, seat: 0 } as const;
  const carrier = { kind: 'person', ...at, profession: 'carrier' } as const;
  const hero = { kind: 'person', ...at, profession: 'hero', hero: 'unarmed' } as const;
  const spawn = (figure: object) => ({ seat: 0, figure, point: 'p1', into: 'none', behavior: [], count: 1 });
  const ban = (fields: object) => ({ seat: 0, ...fields, kind: 'houseType', houseType: 'tower' });
  const cartLine = (fields: object) => ({
    kind: 'spawnVehicle',
    seat: 0,
    ...fields,
    vehicleType: 'cart',
    point: 'p1',
    into: 'none',
    withCaptain: false,
  });
  /** The fixture's people, but the saracens take up no druid. */
  const people = peopleIndex({
    ...PEOPLE_TABLE,
    peoples: PEOPLE_TABLE.peoples.map((row) =>
      row.tribe === 'saracen' ? { ...row, offers: row.offers.filter((job) => job !== 'druid') } : row,
    ),
  });
  /** A viking seat 0 holding things of its own people, of others, a hero and a monster. */
  const vikingSeat = () =>
    playersScript({
      seats: [seatRow(0, 'blue'), seatRow(1, 'red')],
      places: [{ id: 'p1', kind: 'point', hx: 4, hy: 4 }],
      units: [
        { id: 'u1', ...carrier },
        { id: 'u2', ...carrier, tribe: 'saracen' },
        { id: 'u3', ...carrier, tribe: 'frank' },
        { id: 'u4', ...hero, tribe: 'viking' },
        { id: 'u5', ...hero, tribe: 'saracen' },
        { id: 'u6', kind: 'vehicle', ...at, tribe: 'saracen', vehicleType: 'cart' },
        { id: 'u7', ...carrier, seat: 1, tribe: 'saracen' },
        { id: 'u8', kind: 'monster', ...at, species: 'werewolf' },
        { id: 'u9', kind: 'vehicle', ...at, vehicleType: 'cart' },
        { id: 'u10', ...carrier, profession: 'druid' },
      ],
      start: {
        papers: [],
        bans: [ban({}), ban({ tribe: 'saracen' }), ban({ tribe: 'frank' })],
        weather: [],
      },
      folders: [
        {
          id: 'f1',
          rules: [
            {
              id: 'r1',
              require: 'all',
              conditions: [{ kind: 'always' }],
              actions: [
                { kind: 'spawnPeople', ...spawn({ tribe: 'saracen', profession: 'carrier' }) },
                { kind: 'spawnPeople', ...spawn({ tribe: 'saracen', profession: 'carrier' }), seat: 1 },
                { kind: 'spawnPeople', ...spawn({ species: 'werewolf' }) },
                cartLine({ tribe: 'saracen' }),
                { kind: 'spawnPeople', ...spawn({ profession: 'druid' }) },
                cartLine({}),
              ],
            },
          ],
        },
      ],
      computer: [
        {
          seat: 0,
          conditions: [],
          tasks: [
            {
              kind: 'spawnPeople',
              weight: 1,
              condition: 'always',
              figure: { profession: 'carrier' },
              point: 'p1',
              into: 'none',
              count: 2,
            },
          ],
        },
      ],
    });
  const tribes = (script: ScriptDocument) =>
    script.units.map((unit) => ('tribe' in unit ? unit.tribe : undefined));

  it('a new people takes what names none where it has it, keeps the rest of its people, drops a name that became its own and leaves a monster', () => {
    const script = vikingSeat();
    const next = setTribe(script, 0, 'saracen', people);
    expect(tribes(next)).toEqual([
      undefined,
      undefined,
      'frank',
      'viking',
      'saracen',
      undefined,
      'saracen',
      undefined,
      undefined,
      // The saracens take up no druid, so he stays a viking.
      'viking',
    ]);
    expect(next.units[7]).toBe(script.units[7]);
    // The ban that named the new people is now the ban the seat held for its own.
    expect(next.start.bans).toEqual([ban({}), ban({ tribe: 'frank' })]);
    const actions = next.folders[0]?.rules[0]?.actions ?? [];
    expect(actions[0]).toMatchObject({ figure: { profession: 'carrier' } });
    expect(actions[0]).not.toHaveProperty('figure.tribe');
    expect(actions[1]).toMatchObject({ figure: { tribe: 'saracen' } });
    expect(actions[2]).toEqual({ kind: 'spawnPeople', ...spawn({ species: 'werewolf' }) });
    expect(actions[3]).not.toHaveProperty('tribe');
    expect(actions[4]).toMatchObject({ figure: { tribe: 'viking', profession: 'druid' } });
    expect(actions[5]).not.toHaveProperty('tribe');
    expect(next.computer[0]?.tasks[0]).toMatchObject({ figure: { profession: 'carrier' } });
    expect(next.computer[0]?.tasks[0]).not.toHaveProperty('figure.tribe');

    // Back to the vikings, what follows the seat follows it back; what named the saracens is the
    // seat's own and so a viking now.
    const back = setTribe(next, 0, 'viking', people);
    expect(tribes(back)).toEqual([
      undefined,
      undefined,
      'frank',
      'viking',
      'saracen',
      undefined,
      'saracen',
      undefined,
      undefined,
      undefined,
    ]);
    expect(back.computer).toEqual(script.computer);
    const [, , ...kept] = script.folders[0]?.rules[0]?.actions ?? [];
    const [, , monster, cart, ...rest] = back.folders[0]?.rules[0]?.actions ?? [];
    expect(monster).toEqual(kept[0]);
    expect(cart).not.toHaveProperty('tribe');
    expect(rest).toEqual(kept.slice(2));
  });

  it('a monster people has no one, so what named none keeps its people by name, and a change back leaves all as it was', () => {
    const script = vikingSeat();
    const next = setTribe(script, 0, 'weresnake', people);
    expect(tribes(next)).toEqual([
      'viking',
      'saracen',
      'frank',
      'viking',
      'saracen',
      'saracen',
      'saracen',
      undefined,
      'viking',
      'viking',
    ]);
    expect(next.start.bans).toEqual([
      ban({ tribe: 'viking' }),
      ban({ tribe: 'saracen' }),
      ban({ tribe: 'frank' }),
    ]);
    const actions = next.folders[0]?.rules[0]?.actions ?? [];
    expect(actions[4]).toMatchObject({ figure: { tribe: 'viking', profession: 'druid' } });
    expect(actions[5]).toMatchObject({ tribe: 'viking' });
    expect(next.computer[0]?.tasks[0]).toMatchObject({ figure: { tribe: 'viking', profession: 'carrier' } });
    expect(setTribe(next, 0, 'viking', people)).toEqual(script);
  });

  it("hides a seat among the lobby table's hidden seats, and leaves a map without the table as it is", () => {
    const lobby = { offers: [], hidden: [3] };
    const script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(3, 'red')], lobby });
    const hidden = setHiddenInMenu(script, 0, true);
    expect(hidden.lobby?.hidden).toEqual([0, 3]);
    expect(hiddenInMenu(hidden, 0)).toBe(true);
    const shown = setHiddenInMenu(script, 3, false);
    expect(hiddenInMenu(shown, 3)).toBe(false);
    expect(shown.lobby).toEqual({ offers: [] });
    const tableless = playersScript({ seats: [seatRow(0, 'blue')] });
    expect(setHiddenInMenu(tableless, 0, true)).toBe(tableless);
    expect(hiddenInMenu(tableless, 0)).toBe(false);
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
    expect(model.main.texts.texts.t2).toEqual({ pol: 'Osada Olafa' });

    const full = {
      ...model,
      main: { ...model.main, texts: { ...model.main.texts, texts: { t999999999: {} } } },
    };
    expect(setSeatName(full, null, 1, 'Osada').refused).toBe('noFreeId');
  });
});
