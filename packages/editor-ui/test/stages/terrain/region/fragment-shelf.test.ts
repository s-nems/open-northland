// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { openTerrainStage, useTerrainStageDom, WIDTH } from '../../../support/terrain-stage.js';

useTerrainStageDom();

describe('„Zapisane fragmenty”', () => {
  it('saves the selection under „Zapisane fragmenty”, pastes it from its card, and takes a removed one back', async () => {
    const { key, pointer, click, seen, terrain, clipboard, fragments, stepName } = await openTerrainStage();
    key('s');
    const shelfButton = (text: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('.editor-fragments .on-button')].find(
        (control) => control.textContent === text,
      );
    // Nothing is selected yet: the button says what it waits for.
    shelfButton('Zapisz fragment')?.click();
    expect(seen.said).toEqual(['Najpierw zaznacz fragment na mapie']);
    // The pond at (9, 9) with a cell of meadow round it.
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    shelfButton('Zapisz fragment')?.click();
    const name = document.querySelector<HTMLInputElement>('dialog input');
    expect(name?.value).toMatch(/ 3 x 3$/);
    if (name !== null) name.value = 'Staw';
    name?.dispatchEvent(new Event('input'));
    document.querySelector<HTMLButtonElement>('dialog .on-button--primary')?.click();
    await vi.waitFor(() => expect(seen.said).toEqual(['Zapisano fragment „Staw”.']));
    expect((await fragments.list()).entries).toMatchObject([{ name: 'Staw', columns: 3, rows: 3 }]);

    // The card pastes with nothing copied: the fragment goes to the clipboard and the ghost follows.
    const card = await vi.waitFor(() => {
      const found = document.querySelector<HTMLButtonElement>('.editor-fragment__take');
      if (found === null) throw new Error('no card yet');
      return found;
    });
    expect(card.textContent).toBe('Staw3 x 3 pól');
    expect(clipboard.held).toBeNull();
    card.click();
    await vi.waitFor(() => expect(seen.mouse?.left).toBe('wkleja fragment'));
    expect(clipboard.held).toMatchObject({
      region: { columns: 3, rows: 3 },
      source: { title: 'Staw', fragment: true },
    });
    const water = terrain.names.materials.indexOf('water shallow');
    click(4, 4);
    expect(stepName()).toBe('wklejenie fragmentu (3 x 3)');
    expect(terrain.lanes.materials[4 * WIDTH + 4]).toBe(water);

    const remove = document.querySelector<HTMLButtonElement>('.editor-fragment [aria-label="Usuń"]');
    // A store that does not read now could give nothing back, so the fragment stays.
    vi.spyOn(fragments, 'read').mockRejectedValueOnce(new Error('the store is closing'));
    remove?.click();
    await vi.waitFor(() => expect(seen.said).toEqual(['Nie udało się usunąć fragmentu.']));
    expect((await fragments.list()).entries).toHaveLength(1);
    remove?.focus();
    remove?.click();
    await vi.waitFor(() => expect(seen.said).toEqual(['Usunięto fragment „Staw”.']));
    expect((await fragments.list()).entries).toEqual([]);
    // The card that held the keyboard went, and no other is left to take it.
    expect(document.activeElement).toBe(shelfButton('Wczytaj z pliku'));
    expect(seen.offered.map(({ label }) => label)).toEqual(['Cofnij']);
    seen.offered[0]?.run();
    await vi.waitFor(async () => expect((await fragments.list()).entries).toMatchObject([{ name: 'Staw' }]));
  });
});
