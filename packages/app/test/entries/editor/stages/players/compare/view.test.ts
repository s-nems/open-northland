// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { seatRow } from '../../../../../../../editor/test/fixtures/players.js';
import {
  click,
  control,
  drawn,
  HQ,
  openPlayersStage,
  usePlayersStageDom,
} from '../../../../../support/players-stage.js';

usePlayersStageDom();

const person = (id: string, seat: number, hx: number) => ({
  id,
  kind: 'person',
  hx,
  hy: 100,
  seat,
  tribe: 'viking',
  job: 'woman',
});
/** Seat 0 starts with two people, seat 1 with one, seat 2 has no headquarters, seat 3 is closed. */
const FIELDS = {
  seats: [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'yellow'), seatRow(3, 'grey', { type: 'none' })],
  units: [
    { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, house: HQ, level: 0 },
    person('u2', 0, 102),
    person('u3', 0, 104),
    { id: 'u4', kind: 'building', hx: 160, hy: 100, seat: 1, house: HQ, level: 0 },
    person('u5', 1, 162),
  ],
};
const shownRow = (seat: number) =>
  document.querySelector<HTMLElement>(`.editor-compare tr[data-seat="${seat}"]`);
/** The cell of `column` (from 1, after the player's) in seat `seat`'s row. */
const cell = (seat: number, column: number) => shownRow(seat)?.children[column] as HTMLElement | undefined;
const PEOPLE = 1;
const BUILDINGS = 2;

describe('„Porównanie startów”', () => {
  it('opens in place of the tabs from its button under the list, and the way back returns the keyboard to it', async () => {
    await openPlayersStage(FIELDS, 'skirmish');
    click(control('roster.compare') as Element);
    await drawn();
    const compare = document.querySelector<HTMLElement>('.editor-compare');
    expect(compare?.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>('.editor-players__scroll')?.hidden).toBe(true);
    expect(document.activeElement).toBe(control('compare.seat.0'));
    click(control('compare.back') as Element);
    await drawn();
    expect(compare?.hidden).toBe(true);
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
});
