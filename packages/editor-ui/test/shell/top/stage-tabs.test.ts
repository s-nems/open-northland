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

  it('mark peoples, items and balancing, and leave the converter out of the tab row', async () => {
    const words = await loadEditorMessages('eng');
    const tabs = createStageTabs(words, () => {});
    document.body.append(tabs.element);
    tabs.update('items', (stage) => {
      if (stage === 'peoples') return { state: 'started', count: 0 };
      if (stage === 'items') return { state: 'blocking', count: 2 };
      if (stage === 'balance') return { state: 'warnings', count: 1 };
      return UNMARKED;
    });
    const tabNamed = (name: string) =>
      [...tabs.element.querySelectorAll<HTMLButtonElement>('button')].find(
        (tab) => tab.lastElementChild?.textContent === name,
      );
    const markOf = (name: string) => tabNamed(name)?.querySelector<HTMLElement>('.editor-mark');
    expect([markOf('Peoples')?.hidden, markOf('Peoples')?.dataset.state]).toEqual([false, 'started']);
    expect([markOf('Items')?.hidden, markOf('Items')?.dataset.state, markOf('Items')?.textContent]).toEqual([
      false,
      'blocking',
      '2',
    ]);
    expect([
      markOf('Balancing')?.hidden,
      markOf('Balancing')?.dataset.state,
      markOf('Balancing')?.textContent,
    ]).toEqual([false, 'warnings', '1']);
    expect(tabNamed('Converter')).toBeUndefined();
  });
});
