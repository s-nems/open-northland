// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import {
  armedStage,
  chooseChip,
  choosePerson,
  chooseTile,
  pickIn,
  shownTiles,
  UNPLAYED_TRADE,
  useObjectsStageDom,
} from '../../../support/objects-stage.js';

useObjectsStageDom();

describe('the tiles of „Ludzie”', () => {
  it('shows a people’s persons as a few tiles, whose lists pick whom one places, and search finds a trade', async () => {
    const { stage, model, pick } = await armedStage();
    const kit = () => stage.element.querySelector<HTMLElement>('.editor-objects__kit');
    const placedAt = (at: { col: number; row: number }) =>
      model.main.script.units.find((unit) => unit.hx === at.col && unit.hy === at.row);
    const PRESS = { alt: false, clientX: 0, clientY: 0 };
    const [smithAt, girlAt, boyAt, bakerAt, gathererAt] = [5, 6, 7, 8, 9].map((at) => ({ col: at, row: at }));
    if (smithAt === undefined || girlAt === undefined || boyAt === undefined) throw new Error('no node');
    if (bakerAt === undefined || gathererAt === undefined) throw new Error('no node');
    const nation = (name: string) =>
      stage.element.querySelector<HTMLButtonElement>(`.editor-objects__nation[aria-label="${name}"]`);
    chooseChip(stage.element, 'Budynki');
    nation('Frank')?.click();
    chooseChip(stage.element, 'Ludzie');
    expect(shownTiles(stage.element)).toEqual([
      'Żołnierz',
      'Osadnik',
      'Kobieta',
      'Dziecko',
      'Niemowlę',
      'Bjarni',
    ]);
    // The section arms its people's first tile, not a hero of another people.
    expect(
      stage.element.querySelector(
        '.editor-objects__group:not([hidden]) .editor-objects__tile[aria-selected="true"]',
      )?.textContent,
    ).toBe('Żołnierz');
    nation('Wiking')?.click();
    choosePerson(stage.element, 'Osadnik', 'Kowal', 'unit.job');
    // „Zawód” lists what the tile places, never a trade the people offers that no job plays.
    const trades = [
      ...(kit()?.querySelectorAll('[data-key="unit.job"] ~ [role="listbox"] [role="option"]') ?? []),
    ].map((option) => option.textContent);
    expect(trades).toContain('Kowal');
    expect(trades).not.toContainEqual(expect.stringContaining(UNPLAYED_TRADE));
    pick.picked(smithAt, 1, PRESS);
    expect(placedAt(smithAt)).toMatchObject({ kind: 'person', profession: 'smith' });
    // The tile is drawn as the person it places now.
    const settler = () =>
      [
        ...stage.element.querySelectorAll<HTMLElement>(
          '.editor-objects__group:not([hidden]) .editor-objects__tile',
        ),
      ].find((tile) => tile.textContent === 'Osadnik');
    expect(settler()?.getAttribute('data-tip')).toContain('Osadnik: Kowal');
    // „Ostatnie” names the smith, not the settler the tile placed before the list's pick.
    const recent = () =>
      [...stage.element.querySelectorAll('.editor-objects__recent-kind')].map((kind) =>
        kind.getAttribute('aria-label'),
      );
    expect(recent()).toEqual(['Osadnik: Kowal']);
    choosePerson(stage.element, 'Dziecko', 'dziewczynka', 'unit.sex');
    pick.picked(girlAt, 1, PRESS);
    pickIn(kit(), 'unit.sex', 'chłopiec');
    pick.picked(boyAt, 1, PRESS);
    expect([placedAt(girlAt), placedAt(boyAt)]).toEqual([
      expect.objectContaining({ profession: 'civilian', stage: 'child', sex: 'female' }),
      expect.not.objectContaining({ sex: 'female' }),
    ]);
    // A gatherer's list holds him to one good.
    choosePerson(stage.element, 'Osadnik', 'Zbieracz', 'unit.job');
    pickIn(kit(), 'unit.gathers', 'Drewno');
    pick.picked(gathererAt, 1, PRESS);
    expect(placedAt(gathererAt)).toMatchObject({ profession: 'collector', gathers: 'wood' });
    // Search finds a trade by name and shows it by its tile's pick; choosing it sets the tile's list.
    const search = stage.element.querySelector<HTMLInputElement>('.editor-objects__search input');
    if (search === null) throw new Error('no search');
    search.value = 'piekarz';
    search.dispatchEvent(new Event('input'));
    expect(shownTiles(stage.element)).toEqual(['Osadnik: Piekarz']);
    chooseTile(stage.element, 'Osadnik: Piekarz');
    expect(kit()?.querySelector('[data-key="unit.job"]')?.textContent).toContain('Piekarz');
    pick.picked(bakerAt, 1, PRESS);
    expect(placedAt(bakerAt)).toMatchObject({ profession: 'baker' });
    search.value = '';
    search.dispatchEvent(new Event('input'));
    // Alt + click on the smith arms his tile with his trade.
    pick.picked(smithAt, 1, { ...PRESS, alt: true });
    expect([
      kit()?.querySelector('[data-key="unit.job"]')?.textContent,
      stage.element.querySelector(
        '.editor-objects__group:not([hidden]) .editor-objects__tile[aria-selected="true"]',
      )?.textContent,
    ]).toEqual([expect.stringContaining('Kowal'), 'Osadnik']);
    stage.dispose();
  });
});
