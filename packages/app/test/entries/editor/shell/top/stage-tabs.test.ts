// @vitest-environment jsdom
import { STAGES, type StageId } from '@open-northland/editor/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStageTabs } from '../../../../../src/entries/editor/shell/top/stage-tabs.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';
import { focusArrivesBy, pressOnFocus } from '../../../../support/keyboard-focus.js';

const UNMARKED = { state: 'empty', count: 0 } as const;

/** The tabs with `stage` open and focused; picking a tab opens it, as the shell does. */
async function tabsOn(stage: StageId) {
  const words = await loadEditorMessages('eng');
  const picked: StageId[] = [];
  const tabs = createStageTabs(words, (next) => {
    picked.push(next);
    tabs.update(next, () => UNMARKED);
  });
  document.body.append(tabs.element);
  tabs.update(stage, () => UNMARKED);
  tabs.element.querySelectorAll('button')[STAGES.indexOf(stage)]?.focus();
  return picked;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the stage tabs', () => {
  it('walk with the arrows, Home and End while the keyboard holds the focus', async () => {
    focusArrivesBy('keyboard');
    const picked = await tabsOn('objects');
    expect(pressOnFocus('ArrowRight')).toBe(true);
    expect(pressOnFocus('ArrowLeft')).toBe(true);
    expect(pressOnFocus('End')).toBe(true);
    expect(pressOnFocus('Home')).toBe(true);
    expect(pressOnFocus('ArrowLeft')).toBe(true);
    expect(picked).toEqual(['players', 'objects', 'check', 'terrain', 'check']);
  });

  it('leave the arrows to the map after a click put the focus on a tab', async () => {
    focusArrivesBy('click');
    const picked = await tabsOn('objects');
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) expect(pressOnFocus(key)).toBe(false);
    expect(picked).toEqual([]);
  });

  it('say on the open tab whether its panel is folded, and offer the other state in its tooltip', async () => {
    const words = await loadEditorMessages('eng');
    const tabs = createStageTabs(words, () => {});
    tabs.update('terrain', () => UNMARKED);
    const [open, other] = tabs.element.querySelectorAll('button');
    expect(open?.getAttribute('aria-expanded')).toBe('true');
    expect(other?.hasAttribute('aria-expanded')).toBe(false);
    expect(open?.getAttribute('aria-label')).toContain('Click again to fold the panel away');
    tabs.setFolded(true);
    expect(open?.getAttribute('aria-expanded')).toBe('false');
    expect(open?.getAttribute('aria-label')).toContain('click to show it');
  });
});
