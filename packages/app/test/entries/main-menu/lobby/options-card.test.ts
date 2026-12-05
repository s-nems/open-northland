// @vitest-environment jsdom
import { STANDARD_CUSTOM_RULES } from '@open-northland/lockstep';
import { afterEach, describe, expect, it, onTestFinished } from 'vitest';
import { initialLobbyOptions, type LobbyOptions } from '../../../../src/entries/main-menu/lobby/model.js';
import { lobbyOptionsCard } from '../../../../src/entries/main-menu/lobby/options-card.js';
import { menuSettings, updateSettings } from '../../../../src/entries/main-menu/settings/state.js';
import { formatMessage, formatNumber, messages } from '../../../../src/i18n/index.js';
import { NO_RULE_PRESETS, STANDARD_PRESET_RULES } from '../../../../src/view/settings/rule-presets.js';
import {
  encodeSharedRules,
  SHARED_RULES_MARKER,
  SHARED_RULES_VERSION,
} from '../../../../src/view/settings/rule-share.js';

/** The segment labelled `choice` in the advanced window's strip named `rule`. */
function stripChoice(rule: string, choice: string): HTMLButtonElement | undefined {
  const strip = [...document.querySelectorAll('.main-menu__advanced [role="group"]')].find(
    (group) => document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent === rule,
  );
  return [...(strip?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find(
    (button) => button.textContent === choice,
  );
}

/** The advanced window's button labelled `label`, such as the presets' standard game. */
/** The window's button named `label`, by its text or, for an icon button, its label. */
function windowButton(label: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>('.main-menu__advanced button')].find(
    (button) => (button.getAttribute('aria-label') ?? button.textContent) === label,
  );
}

/** Puts `clipboard` in the page's place for the test. */
function stubClipboard(clipboard: Pick<Clipboard, 'writeText' | 'readText'>): void {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  onTestFinished(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });
}

/** Lets a clipboard's answer land. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

describe('lobbyOptionsCard', () => {
  afterEach(() => updateSettings({ rulePresets: NO_RULE_PRESETS }));

  it("takes the advanced window's weather, day and night, storage and paper choices into the lobby options", () => {
    const options = initialLobbyOptions(new URLSearchParams(), false);
    const card = lobbyOptionsCard(options, false).element;
    document.body.append(card);
    // jsdom lacks the popover API the dropdown opens with.
    const proto = HTMLElement.prototype as Partial<Pick<HTMLElement, 'showPopover' | 'hidePopover'>>;
    proto.showPopover = () => {};
    proto.hidePopover = () => {};
    onTestFinished(() => {
      delete proto.showPopover;
      delete proto.hidePopover;
      card.remove();
    });
    const { weatherLabel, weatherModes, dayNightLabel, dayNightModes, advanced, storage, papers } =
      messages().mainMenu.lobby;
    const entry = card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry');
    expect(entry?.textContent).toContain(advanced.standard);
    entry?.click();
    const pick = (rule: string, choice: string): void => {
      document.querySelector<HTMLButtonElement>(`button[aria-label="${rule}"]`)?.click();
      const list = document.querySelector(`[role="listbox"][aria-label="${rule}"]`);
      const options = list?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [];
      [...options].find((option) => option.textContent === choice)?.click();
    };
    pick(dayNightLabel, dayNightModes.on.label);
    pick(weatherLabel, weatherModes.off.label);
    const tripled = formatMessage(storage.factor, { factor: 3 });
    const storageStrip = [...document.querySelectorAll('.main-menu__advanced [role="group"]')].find(
      (group) =>
        document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent === storage.label,
    );
    [...(storageStrip?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === tripled)
      ?.click();
    document.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${papers.label}"]`)?.click();
    expect(options.dayNight).toBe('on');
    expect(options.weather).toBe('off');
    expect(options.storageCapacity).toBe(3);
    expect(options.papers).toBe(false);
    const summary = card.querySelector('.main-menu__advanced-summary')?.textContent;
    expect(summary).toContain(`${storage.label}: ${tripled}`);
    expect(summary).toContain(`${papers.label}: ${papers.off}`);

    // The standard game's preset puts every advanced rule back in one go.
    windowButton(messages().mainMenu.lobby.presets.standard)?.click();
    expect([options.dayNight, options.weather, options.storageCapacity, options.papers]).toEqual([
      'map',
      'map',
      null,
      true,
    ]);
    expect(entry?.textContent).toContain(advanced.standard);
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
    expect(document.querySelector('.main-menu__advanced')).toBeNull();
  });

  it('takes both resource richness choices and restores the standard the caller names', () => {
    const held: LobbyOptions = { ...initialLobbyOptions(new URLSearchParams(), false), oreYield: 2 };
    const card = lobbyOptionsCard(held, false, { standardOreYield: () => 2 }).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { advanced, basicYield, oreYield } = messages().mainMenu.lobby;
    const entry = card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry');
    // The caller's standard is no change from it.
    expect(entry?.textContent).toContain(advanced.standard);
    entry?.click();
    const segment = (rule: string, factor: number): HTMLButtonElement | undefined => {
      const strip = [...document.querySelectorAll('.main-menu__advanced [role="group"]')].find(
        (group) => document.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent === rule,
      );
      return [...(strip?.querySelectorAll('button') ?? [])].find(
        (button) => button.textContent === formatMessage(basicYield.factor, { factor }),
      );
    };
    segment(basicYield.label, 5)?.click();
    segment(oreYield.label, 1)?.click();
    expect([held.basicYield, held.oreYield]).toEqual([5, null]);
    expect(card.querySelector('.main-menu__advanced-summary')?.textContent).toContain(
      `${oreYield.label}: ×1`,
    );

    windowButton(messages().mainMenu.lobby.presets.standard)?.click();
    expect([held.basicYield, held.oreYield]).toEqual([null, 2]);
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it("leads the card with the game type panel and counts a mode's ore richness as standard", () => {
    const held: LobbyOptions = { ...initialLobbyOptions(new URLSearchParams(), false), oreYield: 3 };
    const modePanel = document.createElement('section');
    const card = lobbyOptionsCard(held, false, { modePanel, standardOreYield: () => 3 }).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { advanced } = messages().mainMenu.lobby;
    expect(card.children[1]).toBe(modePanel);
    expect(card.querySelector('.main-menu__advanced-entry')?.textContent).not.toContain(advanced.changed);
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    expect(windowButton(messages().mainMenu.lobby.presets.standard)?.getAttribute('aria-pressed')).toBe(
      'true',
    );
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('shows only the entry when asked, its window holding fog of war and its reset restoring it', () => {
    const held: LobbyOptions = initialLobbyOptions(new URLSearchParams(), false);
    const card = lobbyOptionsCard(held, false, { entryOnly: true }).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { fogOfWarLabel, settingsTitle } = messages().mainMenu.lobby;
    expect(card.querySelector('[role="switch"]')).toBeNull();
    const entry = card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry');
    expect(entry?.textContent).toContain(settingsTitle);
    entry?.click();
    document
      .querySelector<HTMLButtonElement>(`.main-menu__advanced [aria-label="${fogOfWarLabel}"]`)
      ?.click();
    expect(held.fog).toBe('classic');
    expect(card.querySelector('.main-menu__advanced-summary')?.textContent).toContain(fogOfWarLabel);

    windowButton(messages().mainMenu.lobby.presets.standard)?.click();
    expect(held.fog).toBe('classic-fow');
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('takes a custom rule from its slider and its limit field, the reset restoring the standard game', () => {
    const held: LobbyOptions = initialLobbyOptions(new URLSearchParams(), false);
    const card = lobbyOptionsCard(held, false).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { custom } = messages().mainMenu.lobby;
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    const slider = document.querySelector<HTMLInputElement>(
      `.main-menu__advanced input[type="range"][aria-label="${custom.needsRate.label}"]`,
    );
    if (slider === null) throw new Error('the needs rate has a slider');
    slider.value = '150';
    slider.dispatchEvent(new Event('change'));
    document
      .querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${custom.populationLimit.label}"]`)
      ?.click();
    const limit = document.querySelector<HTMLInputElement>('.main-menu__advanced .main-menu__rule-number');
    if (limit === null) throw new Error('the population limit has a number field');
    limit.value = '350';
    limit.dispatchEvent(new Event('change'));
    expect([held.custom.needsRate, held.custom.populationLimit]).toEqual([150, 350]);
    // A number the limit cannot take keeps the held one.
    limit.value = '0';
    limit.dispatchEvent(new Event('change'));
    expect([held.custom.populationLimit, limit.value]).toEqual([350, '350']);
    expect(card.querySelector('.main-menu__advanced-summary')?.textContent).toContain(
      `${custom.needsRate.label}: 150%`,
    );
    // The strips: a child's food by its units, the half childhood as the reader writes a fraction.
    const halfChildhood = formatMessage(custom.childGrowth.factor, { factor: formatNumber(0.5, 2) });
    stripChoice(
      custom.productionCost.label,
      formatMessage(custom.productionCost.factor, { factor: 3 }),
    )?.click();
    stripChoice(custom.childFood.label, '4')?.click();
    stripChoice(custom.childGrowth.label, halfChildhood)?.click();
    expect([held.custom.productionCost, held.custom.childFood, held.custom.childGrowth]).toEqual([3, 4, 50]);
    // Past the summary's lines, the last one counts the rest and names them on hover.
    expect(card.querySelector<HTMLElement>('.main-menu__advanced-summary .is-count')?.dataset.tip).toContain(
      `${custom.childGrowth.label}: ${halfChildhood}`,
    );

    windowButton(messages().mainMenu.lobby.presets.standard)?.click();
    expect(held.custom).toEqual(STANDARD_CUSTOM_RULES);
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('offers no custom rule where the caller turns them off', () => {
    const card = lobbyOptionsCard(initialLobbyOptions(new URLSearchParams(), false), false, {
      offersCustomRules: false,
    }).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    expect(document.querySelector('.main-menu__advanced input')).toBeNull();
    // Its few rules stand in one column with a reset, and no presets.
    expect(document.querySelector('.main-menu__advanced [role="tab"]')).toBeNull();
    expect(document.querySelector('.main-menu__presets')).toBeNull();
    expect(windowButton(messages().mainMenu.lobby.advanced.reset)).toBeDefined();
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('greys out a rule while the rule it depends on is off, keeping its value', () => {
    const held: LobbyOptions = {
      ...initialLobbyOptions(new URLSearchParams(), false),
      settlerNeeds: false,
      professionProgression: false,
    };
    held.custom = { ...held.custom, needsRate: 150, learningSlowdown: 3 };
    const card = lobbyOptionsCard(held, false).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { custom, needsLabel } = messages().mainMenu.lobby;
    const row = (label: string): Element | null | undefined =>
      document
        .querySelector(`.main-menu__advanced [aria-label="${label}"]`)
        ?.closest('.main-menu__lobby-option-row');
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    expect(row(custom.needsRate.label)?.hasAttribute('inert')).toBe(true);
    const learning = [...document.querySelectorAll('.main-menu__advanced span')].find(
      (span) => span.textContent === custom.learningSlowdown.label,
    );
    expect(learning?.closest('.main-menu__lobby-option-row')?.hasAttribute('inert')).toBe(true);
    document.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${needsLabel}"]`)?.click();
    expect(held.settlerNeeds).toBe(true);
    expect(row(custom.needsRate.label)?.hasAttribute('inert')).toBe(false);
    expect(held.custom.needsRate).toBe(150);
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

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

  it('offers the map setting only on a multiplayer map', () => {
    const { mapModes } = messages().mainMenu.lobby;
    const offered = (multiplayerMap: boolean): boolean =>
      [
        ...lobbyOptionsCard(
          initialLobbyOptions(new URLSearchParams(), false),
          multiplayerMap,
        ).element.querySelectorAll('button'),
      ].some((button) => button.textContent === mapModes.recon.label);
    expect(offered(true)).toBe(true);
    expect(offered(false)).toBe(false);
  });
});
