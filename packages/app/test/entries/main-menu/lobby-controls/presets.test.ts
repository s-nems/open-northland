// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { initialLobbyOptions, type LobbyOptions } from '../../../../src/entries/main-menu/lobby/model.js';
import { lobbyOptionsCard } from '../../../../src/entries/main-menu/lobby/options-card.js';
import { menuSettings, updateSettings } from '../../../../src/entries/main-menu/settings/state.js';
import { formatMessage, messages } from '../../../../src/i18n/index.js';
import { NO_RULE_PRESETS } from '../../../../src/view/match-rules/presets.js';
import { stripChoice, windowButton } from '../../../support/rules-window.js';

describe('presetBar', () => {
  afterEach(() => updateSettings({ rulePresets: NO_RULE_PRESETS }));

  it('saves the rules as a named preset, applies it in one change and names it on the card', () => {
    const held: LobbyOptions = initialLobbyOptions(new URLSearchParams(), false);
    const changes: unknown[] = [];
    const card = lobbyOptionsCard(held, false, { onChange: () => changes.push(held.custom) }).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { presets, custom, storage } = messages().mainMenu.lobby;
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    stripChoice(custom.buildingCost.label, formatMessage(custom.buildingCost.factor, { factor: 3 }))?.click();
    stripChoice(storage.label, formatMessage(storage.factor, { factor: 5 }))?.click();
    // An empty slot opens the name field over the bar; saving keeps the window's rules there.
    document.querySelector<HTMLButtonElement>('.main-menu__preset.is-empty')?.click();
    const name = document.querySelector<HTMLInputElement>('.main-menu__preset-name');
    expect(name?.value).toBe(formatMessage(presets.slot, { n: 1 }));
    if (name === null) throw new Error('the slot asks for a name');
    name.value = '  Rich and slow builds  ';
    name.form?.requestSubmit();
    const kept = 'Rich and slow bu';
    expect(windowButton(kept)?.getAttribute('aria-pressed')).toBe('true');
    expect(card.querySelector('.main-menu__advanced-summary')?.textContent).toBe(
      formatMessage(presets.summary, { name: kept }),
    );
    // Standard restores the standard game; the preset brings both rules back as one change.
    windowButton(presets.standard)?.click();
    expect([held.custom.buildingCost, held.storageCapacity]).toEqual([null, null]);
    changes.length = 0;
    windowButton(kept)?.click();
    expect([held.custom.buildingCost, held.storageCapacity]).toEqual([3, 5]);
    expect(changes).toHaveLength(1);
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('empties a kept preset from its editor, the slot offering a save again with the focus on it', () => {
    const held = initialLobbyOptions(new URLSearchParams(), false);
    const card = lobbyOptionsCard(held, false).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { presets, custom } = messages().mainMenu.lobby;
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    const remove = (): HTMLButtonElement | undefined => windowButton(presets.remove);
    document.querySelector<HTMLButtonElement>('.main-menu__preset.is-empty')?.click();
    // An empty slot has nothing to delete.
    expect(remove()?.hidden).toBe(true);
    document.querySelector<HTMLInputElement>('.main-menu__preset-name')?.form?.requestSubmit();
    stripChoice(custom.buildingCost.label, formatMessage(custom.buildingCost.factor, { factor: 2 }))?.click();
    document.querySelector<HTMLButtonElement>('[data-preset-edit="0"]')?.click();
    expect(remove()?.hidden).toBe(false);
    remove()?.click();
    expect(menuSettings().rulePresets.slots[0]).toBeNull();
    expect(document.querySelector('.main-menu__preset-editor:not([hidden])')).toBeNull();
    const slot = document.querySelector<HTMLButtonElement>('[data-preset="0"]');
    expect(slot?.classList.contains('is-empty')).toBe(true);
    expect(document.activeElement).toBe(slot);
    // The rules stay as they were.
    expect(held.custom.buildingCost).toBe(2);
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('closes the name editor on Escape from its field or a button, the screen behind never seeing it', () => {
    const card = lobbyOptionsCard(initialLobbyOptions(new URLSearchParams(), false), false).element;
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
    const editor = (): HTMLFormElement | null | undefined =>
      document.querySelector<HTMLInputElement>('.main-menu__preset-name:not(.main-menu__rules-text)')?.form;
    for (const target of [
      () => document.querySelector<HTMLInputElement>('.main-menu__preset-name:not(.main-menu__rules-text)'),
      () => windowButton(presets.cancel),
    ]) {
      document.querySelector<HTMLButtonElement>('.main-menu__preset.is-empty')?.click();
      expect(editor()?.hidden).toBe(false);
      target()?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      );
      expect(editor()?.hidden).toBe(true);
    }
    expect(outside).toEqual([]);
    expect(document.querySelector('.main-menu__advanced')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });
});
