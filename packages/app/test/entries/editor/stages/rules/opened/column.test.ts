// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveLocale } from '../../../../../../src/i18n/index.js';
import { click, openRulesStage, ruleRow, stubRulesLayout } from '../../../../../support/rules-stage.js';

// The English words never arrive, as offline.
vi.mock('../../../../../../src/i18n/editor/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../../../src/i18n/editor/index.js')>();
  return {
    ...actual,
    loadEditorMessages: (locale: Parameters<typeof actual.loadEditorMessages>[0]) =>
      locale === 'eng' ? Promise.reject(new Error('offline')) : actual.loadEditorMessages(locale),
  };
});

beforeEach(() => {
  stubRulesLayout();
  setActiveLocale('pol');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the opened rule column', () => {
  it("searches in the author's language when the English words fail to load", async () => {
    await openRulesStage();
    // The failed load settles before the picker opens.
    await Promise.resolve();
    click(ruleRow(4));
    const add = [...document.querySelectorAll<HTMLElement>('[data-focus]')].find(
      (node) => node.dataset.focus === 'actions:add',
    );
    click(add as Element);
    const input = document.querySelector<HTMLInputElement>('.editor-picker__search input');
    if (input === null) throw new Error('no picker search');
    input.value = 'wróg';
    input.dispatchEvent(new Event('input'));
    expect(document.querySelector('.editor-picker__entry[aria-pressed="true"]')?.textContent).toContain(
      'stosunek',
    );
  });
});
