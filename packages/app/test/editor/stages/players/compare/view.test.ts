// @vitest-environment jsdom

import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { decodedTerrainOf, type MapModel } from '@open-northland/editor/model';
import { type ObjectMeasure, START_SURROUNDINGS_HEXES } from '@open-northland/editor/players';
import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../../editor/test/fixtures/players.js';
import { openGround, uniformGround } from '../../../../../../editor/test/support/ground.js';
import {
  click,
  control,
  drawn,
  HQ,
  openPlayersStage,
  usePlayersStageDom,
} from '../../../support/players-stage.js';

usePlayersStageDom();

const person = (id: string, seat: number, hx: number) => ({
  id,
  kind: 'person',
  hx,
  hy: 100,
  seat,
  profession: 'civilian',
  sex: 'female',
});
/** Seat 0 starts with two people, seat 1 with one, seat 2 has no headquarters, seat 3 is closed. */
const FIELDS = {
  seats: [
    seatRow(0, 'blue'),
    seatRow(1, 'red'),
    seatRow(2, 'yellow'),
    seatRow(3, 'grey', { control: 'none' }),
  ],
  units: [
    { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: HQ, set: 'viking' },
    person('u2', 0, 102),
    person('u3', 0, 104),
    { id: 'u4', kind: 'building', hx: 160, hy: 100, seat: 1, houseType: HQ, set: 'viking' },
    person('u5', 1, 162),
  ],
};
const shownRow = (seat: number) =>
  document.querySelector<HTMLElement>(`.editor-compare tr[data-seat="${seat}"]`);
/** The cell of `column` (from 1, after the player's) in seat `seat`'s row. */
const cell = (seat: number, column: number) => shownRow(seat)?.children[column] as HTMLElement | undefined;
const PEOPLE = 1;
const BUILDINGS = 2;
const DEPOSITS = 7;

/** A meadow on the lattice of the fixture's world, 200 x 200 nodes. */
const MEADOW = decodedTerrainOf(openGround(uniformGround(100, 100, 'meadow green', 'meadow 01')).terrain);
/** A deposit of the test holds as many units of its good as its level. */
const DEPOSIT_GOODS: Readonly<Record<string, string>> = { iron: 'Żelazo', clay: 'Glina' };
const deposits: ObjectMeasure = (name, level) => {
  const good = DEPOSIT_GOODS[name];
  return good === undefined ? undefined : { column: 'deposits', good, units: level };
};
/** One terrain edit that puts a deposit of `name` at `level` on node `(hx, hy)` of the main map. */
function placeDeposit(model: MapModel, name: string, hx: number, hy: number, level: number): void {
  const edit = model.editTerrain(null);
  const node = hy * model.main.terrain.width * HALF_CELLS_PER_CELL + hx;
  edit.set('objectType', node, edit.nameIndex('objects', name));
  edit.set('objectLevel', node, level);
  edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
}

describe('„Porównanie startów”', () => {
  it('opens in place of both columns from its button in „Cała mapa”, and the way back returns the keyboard to it', async () => {
    await openPlayersStage(FIELDS, 'skirmish');
    click(control('roster.compare') as Element);
    await drawn();
    const compare = document.querySelector<HTMLElement>('.editor-compare');
    expect(compare?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('.editor-players__columns')?.hidden).toBe(true);
    expect(document.activeElement).toBe(control('compare.seat.0'));
    click(control('compare.back') as Element);
    await drawn();
    expect(compare?.hidden).toBe(true);
    expect(document.activeElement).toBe(control('roster.compare'));
  });

  it('goes back to the list of players with Esc, which goes no further', async () => {
    await openPlayersStage(FIELDS, 'skirmish');
    click(control('roster.compare') as Element);
    await drawn();
    const esc = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Escape' });
    control('compare.seat.0')?.dispatchEvent(esc);
    await drawn();
    expect(esc.defaultPrevented).toBe(true);
    expect(document.querySelector<HTMLElement>('.editor-compare')?.hidden).toBe(true);
    expect(document.activeElement).toBe(control('roster.compare'));
  });

  it('marks the lowest value of a column where the values differ, and says why a seat has no row of values', async () => {
    await openPlayersStage(FIELDS, 'skirmish');
    click(control('roster.compare') as Element);
    await drawn();
    expect([cell(0, PEOPLE)?.dataset.low, cell(1, PEOPLE)?.dataset.low]).toEqual([undefined, 'true']);
    expect(cell(1, PEOPLE)?.textContent).toBe('1najmniej');
    // Each start holds one building, so no mark.
    expect([cell(0, BUILDINGS)?.dataset.low, cell(1, BUILDINGS)?.dataset.low]).toEqual([
      undefined,
      undefined,
    ]);
    expect(shownRow(2)?.textContent).toContain('Bez miejsca startu.');
    expect(shownRow(3)?.textContent).toContain('Zamknięty: nie ma go w grze.');
    expect(shownRow(3)?.querySelector('button')).toBeNull();
  });

  it('puts the seats a person takes first and marks only among them; the rest follow under a heading, unmarked', async () => {
    // Persons' seats 0 (two people) and 4 (four); computer seat 1 has the fewest, one.
    await openPlayersStage(
      {
        seats: [
          seatRow(0, 'blue', { control: 'human' }),
          ...FIELDS.seats.slice(1),
          seatRow(4, 'green', { control: 'human' }),
        ],
        units: [
          ...FIELDS.units,
          { id: 'u6', kind: 'building', hx: 130, hy: 140, seat: 4, houseType: HQ, set: 'viking' },
          ...['u7', 'u8', 'u9', 'u10'].map((id, at) => person(id, 4, 132 + at)),
        ],
      },
      'skirmish',
    );
    click(control('roster.compare') as Element);
    await drawn();
    const lines = [...document.querySelectorAll<HTMLElement>('.editor-compare tbody tr')];
    expect(lines.map((line) => line.dataset.seat ?? line.textContent)).toEqual([
      '0',
      '4',
      'Miejsca, których nie zajmie człowiek',
      '1',
      '2',
      '3',
    ]);
    expect([cell(0, PEOPLE)?.dataset.low, cell(4, PEOPLE)?.dataset.low]).toEqual(['true', undefined]);
    expect(cell(1, PEOPLE)?.textContent).toBe('1');
  });

  it('measures the neighbourhood within the radius the author steps to, says it above the table and draws it on the map until it closes', async () => {
    const { model, reaches } = await openPlayersStage(FIELDS, 'skirmish', {
      terrain: MEADOW,
      objectMeasure: deposits,
    });
    // 35 hexes west of seat 0's headquarters, past the radius the window opens with.
    placeDeposit(model, 'clay', 65, 100, 20);
    click(control('roster.compare') as Element);
    await drawn();
    expect(cell(0, DEPOSITS)?.textContent).toBe('0');
    click(control('compare.radius.more') as Element);
    expect(document.querySelector('.editor-compare__head .editor-note')?.textContent).toContain('35 hexach');
    expect(cell(0, DEPOSITS)?.textContent).toBe('20Glina 20');
    expect(reaches.at(-1)).toBe(35);
    click(control('compare.back') as Element);
    expect(reaches.at(-1)).toBe(START_SURROUNDINGS_HEXES);
  });

  it('compares each good of the deposits apart: a start without iron round it reads so, its sum unmarked', async () => {
    const { model } = await openPlayersStage(FIELDS, 'skirmish', {
      terrain: MEADOW,
      objectMeasure: deposits,
    });
    // Seat 0 holds 30 clay and 5 iron, seat 1 40 clay and no iron.
    placeDeposit(model, 'clay', 98, 100, 30);
    placeDeposit(model, 'iron', 96, 100, 5);
    placeDeposit(model, 'clay', 162, 100, 40);
    click(control('roster.compare') as Element);
    await drawn();
    expect(cell(0, DEPOSITS)?.dataset.low).toBeUndefined();
    expect(cell(1, DEPOSITS)?.dataset.low).toBe('true');
    expect(cell(1, DEPOSITS)?.textContent).toBe('40Glina 40Żelazo: brak');
  });

  it('measures a seat with people but no headquarters round them, and offers „Postaw start” only to a seat without units', async () => {
    const { centred } = await openPlayersStage(
      {
        ...FIELDS,
        seats: [...FIELDS.seats, seatRow(4, 'green')],
        units: [...FIELDS.units, person('u6', 4, 130)],
      },
      'skirmish',
    );
    click(control('roster.compare') as Element);
    await drawn();
    expect(shownRow(4)?.querySelector('th small')?.textContent).toBe('start bez kwatery, 130, 100');
    expect(shownRow(4)?.textContent).not.toContain('Postaw start');
    click(control('compare.seat.4') as Element);
    expect(centred.at(-1)).toEqual({ hx: 130, hy: 100 });
    expect(shownRow(2)?.textContent).toContain('Postaw start');
  });

  it('a row’s player selects it and centres the map on its start; „Postaw start” arms the map for a seat without one', async () => {
    const { centred, armed } = await openPlayersStage(FIELDS, 'skirmish');
    click(control('roster.compare') as Element);
    await drawn();
    click(control('compare.seat.1') as Element);
    expect(shownRow(1)?.getAttribute('aria-current')).toBe('true');
    expect(centred.at(-1)).toEqual({ hx: 160, hy: 100 });
    click(control('compare.seat.2') as Element);
    await drawn();
    expect(document.querySelector<HTMLElement>('.editor-compare')?.hidden).toBe(true);
    expect(armed.current?.purpose).toBe('Postaw start: gracz 2 (żółty). Kliknij miejsce na mapie.');
  });

  it('lets go of what it measured when it closes and when the stage hides, and measures anew', async () => {
    // Each measurement reads the deposit round seat 0's start through the stage's object measure.
    let reads = 0;
    const counting: ObjectMeasure = (name, level, infinite) => {
      reads += 1;
      return deposits(name, level, infinite);
    };
    const { model, stage } = await openPlayersStage(FIELDS, 'skirmish', {
      terrain: MEADOW,
      objectMeasure: counting,
    });
    placeDeposit(model, 'clay', 98, 100, 30);
    click(control('roster.compare') as Element);
    await drawn();
    const measured = reads;
    expect(measured).toBeGreaterThan(0);
    // Drawn again over the same map, it keeps what it measured.
    stage.opened();
    expect(reads).toBe(measured);
    click(control('compare.back') as Element);
    click(control('roster.compare') as Element);
    await drawn();
    expect(reads).toBe(measured * 2);
    stage.left();
    stage.opened();
    expect(reads).toBe(measured * 3);
  });
});
