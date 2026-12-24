// @vitest-environment jsdom
import type { StageId } from '@open-northland/editor/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEditorMessages } from '../../../src/i18n/index.js';
import type { PanelId } from '../../../src/shell/frame/panels.js';
import { createStageTabs } from '../../../src/shell/top/stage-tabs.js';
import { focusArrivesBy, pressOnFocus } from '../../support/keyboard-focus.js';

const UNMARKED = { state: 'empty', count: 0 } as const;

/** The tabs with `stage` open and focused; picking a tab opens it, as the shell does. */
async function tabsOn(stage: StageId) {
  const words = await loadEditorMessages('eng');
  const picked: PanelId[] = [];
  const tabs = createStageTabs(words, (next) => {
    picked.push(next);
    tabs.update(next, () => UNMARKED);
  });
  document.body.append(tabs.element);
  tabs.update(stage, () => UNMARKED);
  tabs.element.querySelector<HTMLButtonElement>('button[aria-selected="true"]')?.focus();
  return picked;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the stage tabs', () => {
  it('leave the arrows to the map after a click put the focus on a tab', async () => {
    focusArrivesBy('click');
    const picked = await tabsOn('objects');
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) expect(pressOnFocus(key)).toBe(false);
    expect(picked).toEqual([]);
  });
});
