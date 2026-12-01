// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import {
  control,
  input,
  MAPS,
  notes,
  openAddons,
  pick,
  shownForm,
  switchOf,
  type,
  useAddonsPage,
} from '../../../../../support/addons-tab.js';

const MODE = 3;

useAddonsPage();

describe('the mode form', () => {
  it('waits for the author to pick the map, writing nothing, and the pick switches the mode on in one undo step', async () => {
    const opened = await openAddons(rulesScript(), MODE);
    expect(switchOf().getAttribute('aria-disabled') ?? String(switchOf().disabled)).toBe('true');
    expect(control<HTMLButtonElement>('mode.of').textContent).toBe(opened.words.mode.pick);
    expect(opened.model.meta.listing.mode).toBeUndefined();
    pick('mode.of', 'Forteca');
    expect(opened.model.meta.listing.mode).toEqual({ of: 'forteca', title: { pol: 'Dolina' } });
    expect(opened.history.nextUndo?.name.key).toBe('rules.addons.mode.steps.on');
    const row = document.querySelectorAll('.editor-addons__row')[MODE];
    expect(row?.querySelector('.editor-addons__state')?.textContent).toBe('włączone · tryb mapy „Forteca”');
    pick('mode.of', 'Fiord');
    expect(opened.model.meta.listing.mode?.of).toBe('fjord');
  });

  it("refuses to empty the title's last language beside it, and shows the title again", async () => {
    const opened = await openAddons(rulesScript(), MODE);
    pick('mode.of', 'Fiord');
    type('mode.title', ' ');
    expect(notes()).toEqual([opened.words.mode.refusals.nameNeeded]);
    expect(input('mode.title').value).toBe('Dolina');
  });

  it('offers no map whose id a map of the format cannot name, as an installed map may have', async () => {
    await openAddons(rulesScript(), MODE, [{ id: 'Fjord_V2', title: 'Fiord 2' }, ...MAPS]);
    const labels = [
      ...shownForm().querySelectorAll('[data-key="mode.of"] ~ [role="listbox"] [role="option"]'),
    ].map((option) => option.textContent);
    expect(labels.some((label) => label?.includes('Fjord_V2'))).toBe(false);
  });

  it('says so while the game lists no other map, its switch unavailable', async () => {
    const opened = await openAddons(rulesScript(), MODE, []);
    expect(switchOf().getAttribute('aria-disabled') ?? String(switchOf().disabled)).toBe('true');
    expect(shownForm().querySelector('.editor-addon__needs')?.textContent).toBe(opened.words.mode.needsMaps);
  });
});
