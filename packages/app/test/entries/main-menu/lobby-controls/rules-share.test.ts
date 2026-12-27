// @vitest-environment jsdom

import { formatMessage, messages } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { initialLobbyOptions } from '../../../../src/entries/main-menu/lobby/model.js';
import { lobbyOptionsCard } from '../../../../src/entries/main-menu/lobby/options-card.js';
import { SHARED_RULES_MARKER, SHARED_RULES_VERSION } from '../../../../src/view/match-rules/share.js';
import { settle, stripChoice, stubClipboard, windowButton } from '../../../support/rules-window.js';

/** Presses Escape on `target`, as the keyboard would. */
const pressEscape = (target: Element | null | undefined): void => {
  target?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
};

describe('rulesShare', () => {
  // The bar's messages leave seconds later; left on the real clock they would fire in a later test file.
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('copies the rules as a text and pastes one back as one change, refusing a text it cannot take whole', async () => {
    let clipboard = '';
    stubClipboard({
      writeText: async (text: string) => {
        clipboard = text;
      },
      readText: async () => clipboard,
    });
    const held = initialLobbyOptions(new URLSearchParams());
    const changes: unknown[] = [];
    const card = lobbyOptionsCard(held, false, { onChange: () => changes.push(held.custom) }).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { presets, custom, storage } = messages().mainMenu.lobby;
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    stripChoice(custom.buildingCost.label, formatMessage(custom.buildingCost.factor, { factor: 3 }))?.click();
    stripChoice(storage.label, formatMessage(storage.factor, { factor: 5 }))?.click();
    const message = (): string | null | undefined =>
      document.querySelector('.main-menu__presets-message:not([hidden])')?.textContent;
    windowButton(presets.copy)?.click();
    await settle();
    expect(JSON.parse(clipboard)).toEqual({
      [SHARED_RULES_MARKER]: SHARED_RULES_VERSION,
      rules: { buildingCost: 3, storageCapacity: 5 },
    });
    // A done copy shows a check on its button and says so in its tip.
    expect(message()).toBe(presets.copied);
    expect(windowButton(presets.copy)?.classList.contains('is-done')).toBe(true);
    expect(windowButton(presets.copy)?.dataset.tip).toBe(presets.copied);
    windowButton(presets.standard)?.click();
    changes.length = 0;
    windowButton(presets.paste)?.click();
    await settle();
    expect([held.custom.buildingCost, held.storageCapacity]).toEqual([3, 5]);
    expect(changes).toHaveLength(1);
    expect(message()).toBe(presets.pasted);
    // A text with one value this build does not offer changes nothing.
    clipboard = JSON.stringify({
      [SHARED_RULES_MARKER]: SHARED_RULES_VERSION,
      rules: { buildingCost: 2, storageCapacity: 4 },
    });
    windowButton(presets.paste)?.click();
    await settle();
    expect([held.custom.buildingCost, held.storageCapacity]).toEqual([3, 5]);
    expect(message()).toBe(presets.refused.rule);
    expect(document.querySelector('.main-menu__presets-message')?.classList.contains('is-quiet')).toBe(false);
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('closes the text field on Escape from its field or a button, the screen behind never seeing it', async () => {
    stubClipboard({ readText: () => Promise.reject(new Error('denied')) });
    const card = lobbyOptionsCard(initialLobbyOptions(new URLSearchParams()), false).element;
    document.body.append(card);
    const outside: string[] = [];
    const listen = (event: KeyboardEvent): number => outside.push(event.key);
    window.addEventListener('keydown', listen);
    onTestFinished(() => {
      window.removeEventListener('keydown', listen);
      card.remove();
    });
    const { presets } = messages().mainMenu.lobby;
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    const field = (): HTMLInputElement | null =>
      document.querySelector<HTMLInputElement>('.main-menu__rules-text');
    for (const target of [field, () => windowButton(presets.apply)]) {
      windowButton(presets.paste)?.click();
      await settle();
      expect([field()?.closest('[hidden]'), field()?.value]).toEqual([null, '']);
      pressEscape(target());
      expect(field()?.closest('[hidden]')).not.toBeNull();
      expect(document.activeElement).toBe(windowButton(presets.paste));
    }
    expect(outside).toEqual([]);
    expect(document.querySelector('.main-menu__advanced')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });
});
