// @vitest-environment jsdom
import {
  CUSTOM_RULE_CHOICES,
  CUSTOM_RULE_NAMES,
  type CustomRuleName,
  DAY_NIGHT_MODES,
  POPULATION_LIMIT_RANGE,
  RESOURCE_YIELD_FACTORS,
  STORAGE_CAPACITY_FACTORS,
  WEATHER_MODES,
} from '@open-northland/lockstep';
import { describe, expect, it, onTestFinished } from 'vitest';
import { initialLobbyOptions } from '../../../../src/entries/main-menu/lobby/model.js';
import { lobbyOptionsCard } from '../../../../src/entries/main-menu/lobby/options-card.js';
import { formatMessage, messages } from '../../../../src/i18n/index.js';
import {
  offersPresetRule,
  PRESET_RULE_NAMES,
  type PresetRules,
  STANDARD_PRESET_RULES,
} from '../../../../src/view/match-rules/presets.js';
import {
  decodeSharedRules,
  encodeSharedRules,
  SHARED_RULES_MARKER,
  SHARED_RULES_VERSION,
} from '../../../../src/view/match-rules/share.js';
import { settle, stripChoice, stubClipboard, windowButton } from '../../../support/rules-window.js';

/** A value other than the standard game's for every rule beside the custom ones. */
const CHANGED_RULES: Readonly<Record<Exclude<keyof PresetRules, CustomRuleName>, unknown>> = {
  progression: false,
  needs: false,
  papers: false,
  storageCapacity: STORAGE_CAPACITY_FACTORS.at(-1),
  basicYield: RESOURCE_YIELD_FACTORS.at(-1),
  oreYield: RESOURCE_YIELD_FACTORS[0],
  weather: WEATHER_MODES.find((mode) => mode !== STANDARD_PRESET_RULES.weather),
  dayNight: DAY_NIGHT_MODES.find((mode) => mode !== STANDARD_PRESET_RULES.dayNight),
};

/** A shared text that names every rule a preset holds at a value other than the standard game's. */
function everyRuleChanged(): string {
  const custom = CUSTOM_RULE_NAMES.map((rule) => [
    rule,
    rule === 'populationLimit'
      ? POPULATION_LIMIT_RANGE.most
      : rule === 'aiLoot' || rule === 'playerLoot'
        ? false
        : CUSTOM_RULE_CHOICES[rule].at(-1),
  ]);
  const rules = { ...Object.fromEntries(custom), ...CHANGED_RULES };
  for (const [rule, value] of Object.entries(rules)) {
    const name = PRESET_RULE_NAMES.find((known) => known === rule);
    if (name === undefined) throw new Error(`${rule} is no preset rule`);
    expect(offersPresetRule(name, value)).toBe(true);
    expect(value).not.toBe(STANDARD_PRESET_RULES[name]);
  }
  return JSON.stringify({ [SHARED_RULES_MARKER]: SHARED_RULES_VERSION, rules });
}

/** Presses Escape on `target`, as the keyboard would. */
const pressEscape = (target: Element | null | undefined): void => {
  target?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
};

describe('rulesShare', () => {
  it('copies the rules as a text and pastes one back as one change, refusing a text it cannot take whole', async () => {
    let clipboard = '';
    stubClipboard({
      writeText: async (text: string) => {
        clipboard = text;
      },
      readText: async () => clipboard,
    });
    const held = initialLobbyOptions(new URLSearchParams(), false);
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

  it('copies from and pastes into a field where the clipboard cannot be reached', async () => {
    stubClipboard({
      writeText: () => Promise.reject(new Error('denied')),
      readText: () => Promise.reject(new Error('denied')),
    });
    const held = initialLobbyOptions(new URLSearchParams(), false);
    const card = lobbyOptionsCard(held, false).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { presets } = messages().mainMenu.lobby;
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    const field = (): HTMLInputElement | null =>
      document.querySelector<HTMLInputElement>('.main-menu__rules-text');
    windowButton(presets.copy)?.click();
    await settle();
    expect(field()?.closest('[hidden]')).toBeNull();
    expect([field()?.readOnly, field()?.value]).toEqual([true, encodeSharedRules(STANDARD_PRESET_RULES)]);
    expect(document.activeElement).toBe(field());
    windowButton(presets.close)?.click();
    windowButton(presets.paste)?.click();
    await settle();
    const input = field();
    if (input === null) throw new Error('the paste opens a field');
    expect([input.readOnly, input.value]).toEqual([false, '']);
    input.value = `\`\`\`json\n${JSON.stringify({ [SHARED_RULES_MARKER]: SHARED_RULES_VERSION, rules: { needs: false } })}\n\`\`\``;
    input.form?.requestSubmit();
    expect(held.settlerNeeds).toBe(false);
    expect(input.closest('[hidden]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('applies every rule a pasted text names, so a copy gives the same text back', async () => {
    let clipboard = everyRuleChanged();
    stubClipboard({
      writeText: async (text: string) => {
        clipboard = text;
      },
      readText: async () => clipboard,
    });
    const card = lobbyOptionsCard(initialLobbyOptions(new URLSearchParams(), false), false).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { presets } = messages().mainMenu.lobby;
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    const pasted = decodeSharedRules(clipboard);
    windowButton(presets.paste)?.click();
    await settle();
    windowButton(presets.copy)?.click();
    await settle();
    expect(decodeSharedRules(clipboard)).toEqual(pasted);
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('closes the text field on Escape from its field or a button, the screen behind never seeing it', async () => {
    stubClipboard({ readText: () => Promise.reject(new Error('denied')) });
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

  it('lets a clipboard answering after the lobby went change nothing', async () => {
    let written = (): void => undefined;
    stubClipboard({
      writeText: () =>
        new Promise<void>((resolve) => {
          written = () => resolve();
        }),
    });
    const lobby = lobbyOptionsCard(initialLobbyOptions(new URLSearchParams(), false), false);
    document.body.append(lobby.element);
    onTestFinished(() => lobby.element.remove());
    const { presets } = messages().mainMenu.lobby;
    lobby.element.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    const copy = windowButton(presets.copy);
    copy?.click();
    lobby.dispose();
    written();
    await settle();
    expect(copy?.classList.contains('is-done')).toBe(false);
    const message = copy
      ?.closest('.main-menu__presets')
      ?.querySelector<HTMLElement>('.main-menu__presets-message');
    expect(message?.hidden).toBe(true);
  });
});
