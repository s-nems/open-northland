// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { openAddons, useAddonsPage } from '../../../../../support/addons-tab.js';

useAddonsPage();

describe('the sub-map list', () => {
  it('lists each sub-map by its title and its size, under the add-ons', async () => {
    await openAddons(rulesScript());
    const rows = [...document.querySelectorAll('.editor-addons__sub-maps li')].map((row) => row.textContent);
    expect(rows).toEqual(['Jaskinia · 3 x 2 pól']);
  });
});
