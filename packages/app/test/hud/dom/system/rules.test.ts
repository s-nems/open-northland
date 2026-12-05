// @vitest-environment jsdom
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createRulesPage, decorateRulesEntry } from '../../../../src/hud/dom/system/rules.js';
import { rulesReadout, rulesReadoutSource } from '../../../../src/hud/match-rules/model.js';
import { messages } from '../../../../src/i18n/index.js';
import { settle, stubClipboard } from '../../../support/rules-window.js';

const view = rulesReadout(
  rulesReadoutSource(
    { ...NO_RULE_OVERRIDES, needs: false, needsRate: 150, buildingCost: 3 },
    { kind: 'local', multiplayerMap: false, roomDefaults: undefined },
  ),
);

function mountPage() {
  const plane = document.createElement('div');
  document.body.append(plane);
  const scope = new AbortController();
  const onBack = vi.fn();
  const page = createRulesPage({ plane, view, signal: scope.signal, onBack, onClose: vi.fn() });
  onTestFinished(() => scope.abort());
  page.open();
  return { page, onBack };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('the game menu rules', () => {
  it('names their state on the entry, the changed rules one a line in its tip', () => {
    const entry = document.createElement('button');
    decorateRulesEntry(entry, view);
    expect(entry.querySelector('.on-system-menu__state')?.textContent).toBe(view.state);
    expect(entry.classList.contains('is-changed')).toBe(true);
    expect(entry.dataset.tip).toBe(view.changes.join('\n'));
  });

  it('lists every rule read-only with its value, the changed ones marked, and opens on Back', () => {
    const { page, onBack } = mountPage();
    const rows = [...page.el.querySelectorAll<HTMLElement>('.on-rules__row')];
    const marked = rows.filter((row) => row.classList.contains('is-changed')).map((row) => row.dataset.rule);
    expect(marked).toEqual(['needs', 'buildingCost']);
    // The needs rate plays no part while needs are off: dimmed, and no change.
    const dimmed = rows.filter((row) => row.classList.contains('is-inactive')).map((row) => row.dataset.rule);
    expect(dimmed).toEqual(['needsRate']);
    expect(view.changes).toHaveLength(marked.length);
    expect(rows.length).toBe(view.groups.reduce((sum, group) => sum + group.readings.length, 0));
    expect(page.el.querySelector('input:not([hidden]), [role="switch"], select')).toBeNull();
    const back = page.el.querySelector<HTMLButtonElement>('.on-rules__back');
    expect(document.activeElement).toBe(back);
    back?.click();
    expect(onBack).toHaveBeenCalledOnce();
  });

  it('copies the shared text and shows a check for a moment', async () => {
    let clipboard = '';
    stubClipboard({
      writeText: async (text) => {
        clipboard = text;
      },
    });
    const { page } = mountPage();
    const copy = page.el.querySelector<HTMLButtonElement>('.on-rules__copy');
    expect(copy?.getAttribute('aria-label')).toBe(messages().mainMenu.lobby.presets.copy);
    copy?.click();
    await settle();
    expect(clipboard).toBe(view.shared);
    expect(copy?.classList.contains('is-done')).toBe(true);
    expect(copy?.dataset.tip).toBe(messages().mainMenu.lobby.presets.copied);
  });

  it('stands the text selected for a copy by hand where the clipboard refuses', async () => {
    stubClipboard({ writeText: () => Promise.reject(new Error('denied')) });
    const { page } = mountPage();
    page.el.querySelector<HTMLButtonElement>('.on-rules__copy')?.click();
    await settle();
    const field = page.el.querySelector<HTMLInputElement>('.on-rules__text');
    expect([field?.hidden, field?.readOnly, field?.value]).toEqual([false, true, view.shared]);
    expect(document.activeElement).toBe(field);
  });
});
