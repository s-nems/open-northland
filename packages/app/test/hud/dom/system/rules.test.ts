// @vitest-environment jsdom

import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createRulesPage } from '../../../../src/hud/dom/system/rules.js';
import { rulesReadout, rulesReadoutSource } from '../../../../src/hud/match-rules/model.js';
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
