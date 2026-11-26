// @vitest-environment jsdom

import { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { modulesScript } from '../../../../../../../editor/test/fixtures/modules.js';
import { click, control, openAddons, useAddonsPage } from '../../../../../support/addons-tab.js';

const DROPS = 3;

useAddonsPage();

describe('the death drops form', () => {
  it('lists a withheld seat the map lacks as such, and a press takes it out', async () => {
    const script = ScriptDocument.parse({
      ...modulesScript(),
      modules: { deathDrops: { withheldSeats: [1, 7] } },
    });
    const opened = await openAddons(script, DROPS);
    const missing = control<HTMLButtonElement>('seats.7');
    expect(missing.textContent).toBe('gracz 7 (nie ma na mapie)');
    expect(missing.getAttribute('aria-pressed')).toBe('true');
    click(missing);
    expect(opened.model.main.script.modules.deathDrops?.withheldSeats).toEqual([1]);
    expect(document.querySelector('[data-key="seats.7"]')).toBeNull();
  });
});
