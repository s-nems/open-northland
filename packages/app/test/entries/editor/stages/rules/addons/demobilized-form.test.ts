// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { click, openAddons, shownForm, switchOf, useAddonsPage } from '../../../../../support/addons-tab.js';

const DEMOBILIZED = 4;

useAddonsPage();

describe('the start without an army form', () => {
  it('names the seats the computer runs, and switches on as one undo step', async () => {
    const opened = await openAddons({ ...rulesScript(), modules: {} }, DEMOBILIZED);
    expect(shownForm().querySelector('.editor-addon__section .editor-note:last-child')?.textContent).toBe(
      'Na tej mapie komputer prowadzi: gracz 1 (czerwony), gracz 2 (żółty). Pokój gry może mu dać innych graczy.',
    );
    click(switchOf());
    expect(opened.model.main.script.modules.demobilizedStart).toEqual({});
    expect(opened.history.nextUndo?.name.key).toBe('rules.addons.demobilizedStart.steps.on');
  });
});
