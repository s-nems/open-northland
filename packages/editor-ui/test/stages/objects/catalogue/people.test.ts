// @vitest-environment jsdom

import { CIVILIAN_PROFESSION } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { OwnedEntry } from '../../../../src/stages/objects/catalogue/entries.js';
import { createPeopleTiles } from '../../../../src/stages/objects/catalogue/people.js';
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

  it('finds the same kind on another people, and what his tile places there for a person it lacks', () => {
    const unit = (tribe: string, slug: string, person: OwnedEntry['person']): OwnedEntry => ({
      thing: 'owned',
      kind: person === null ? 'building' : 'person',
      slug,
      group: null,
      tribe,
      house: null,
      looks: 0,
      people: tribe,
      label: slug,
      person,
      search: { name: [], graphic: [], place: [] },
    });
    const settler = (tribe: string, profession: string) =>
      unit(tribe, profession, { identity: { profession }, tile: 'settler', picked: profession });
    const [bakery, smithy, frankBakery] = [
      unit('viking', 'bakery', null),
      unit('viking', 'smithy', null),
      unit('frank', 'bakery', null),
    ];
    const [baker, smith] = [settler('viking', 'baker'), settler('viking', 'smith')];
    const [frankMan, frankBaker] = [settler('frank', CIVILIAN_PROFESSION), settler('frank', 'baker')];
    const tiles = createPeopleTiles([bakery, smithy, baker, smith, frankBakery, frankMan, frankBaker], {
      soldier: '',
      settler: '',
      woman: '',
      child: '',
      baby: '',
    });
    expect([bakery, smithy, baker, smith].map((entry) => tiles.alike(entry, 'frank'))).toEqual([
      frankBakery,
      undefined,
      frankBaker,
      frankMan,
    ]);
    tiles.pick(frankBaker);
    expect(tiles.alike(smith, 'frank')).toBe(frankBaker);
  });
});
