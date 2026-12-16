// @vitest-environment jsdom
import { STANDARD_CUSTOM_RULES } from '@open-northland/lockstep';
import { describe, expect, it, onTestFinished } from 'vitest';
import { initialLobbyOptions, type LobbyOptions } from '../../../../src/entries/main-menu/lobby/model.js';
import { lobbyOptionsCard } from '../../../../src/entries/main-menu/lobby/options-card.js';
import { updateSettings } from '../../../../src/entries/main-menu/settings/state.js';
import { formatMessage, formatNumber, messages } from '../../../../src/i18n/index.js';
import {
  NO_RULE_PRESETS,
  RULE_PRESETS_VERSION,
  STANDARD_PRESET_RULES,
} from '../../../../src/view/match-rules/presets.js';
import { stripChoice, windowButton } from '../../../support/rules-window.js';

describe('lobbyOptionsCard', () => {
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

  it('shows only the entry when asked, its window holding fog of war and its standard preset restoring it', () => {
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

  it('takes a custom rule from its slider and its limit field, the standard preset restoring the standard game', () => {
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
    document
      .querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${custom.aiLoot.label}"]`)
      ?.click();
    document
      .querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${custom.playerLoot.label}"]`)
      ?.click();
    expect([
      held.custom.productionCost,
      held.custom.childFood,
      held.custom.childGrowth,
      held.custom.aiLoot,
      held.custom.playerLoot,
    ]).toEqual([3, 4, 50, false, false]);
    // Past the summary's lines, the last one counts the rest and names them on hover.
    expect(card.querySelector<HTMLElement>('.main-menu__advanced-summary .is-count')?.dataset.tip).toContain(
      `${custom.childGrowth.label}: ${halfChildhood}`,
    );

    windowButton(messages().mainMenu.lobby.presets.standard)?.click();
    expect(held.custom).toEqual(STANDARD_CUSTOM_RULES);
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('names a preset only while no basic rule of the same window differs', () => {
    const held: LobbyOptions = initialLobbyOptions(new URLSearchParams(), true);
    const kept = { ...STANDARD_PRESET_RULES, playerHitpoints: 200 };
    updateSettings({
      rulePresets: { version: RULE_PRESETS_VERSION, slots: [{ name: 'Tough', rules: kept }, null, null] },
    });
    onTestFinished(() => void updateSettings({ rulePresets: NO_RULE_PRESETS }));
    const card = lobbyOptionsCard(held, false, { entryOnly: true }).element;
    document.body.append(card);
    onTestFinished(() => card.remove());
    const { custom, fogOfWarLabel } = messages().mainMenu.lobby;
    const summary = (): string | null | undefined =>
      card.querySelector('.main-menu__advanced-summary')?.textContent;
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    document
      .querySelector<HTMLButtonElement>(`.main-menu__advanced [aria-label="${fogOfWarLabel}"]`)
      ?.click();
    windowButton('Tough')?.click();
    expect(held.custom.playerHitpoints).toBe(200);
    expect(summary()).toContain(fogOfWarLabel);
    expect(summary()).toContain(`${custom.playerHitpoints.label}: 200%`);
    document
      .querySelector<HTMLButtonElement>(`.main-menu__advanced [aria-label="${fogOfWarLabel}"]`)
      ?.click();
    expect(summary()).toContain('Tough');
    document.querySelector<HTMLButtonElement>('.main-menu__advanced-done')?.click();
  });

  it('greys out a rule while the rule it depends on is off, keeping its value and counting no change', () => {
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
    const summary = (): string | null | undefined =>
      card.querySelector('.main-menu__advanced-summary')?.textContent;
    card.querySelector<HTMLButtonElement>('.main-menu__advanced-entry')?.click();
    expect(row(custom.needsRate.label)?.hasAttribute('inert')).toBe(true);
    expect(row(custom.needsRate.label)?.classList.contains('is-changed')).toBe(false);
    expect(summary()).not.toContain(custom.needsRate.label);
    expect(summary()).not.toContain(custom.learningSlowdown.label);
    const learning = [...document.querySelectorAll('.main-menu__advanced span')].find(
      (span) => span.textContent === custom.learningSlowdown.label,
    );
    expect(learning?.closest('.main-menu__lobby-option-row')?.hasAttribute('inert')).toBe(true);
    document.querySelector<HTMLButtonElement>(`button[role="switch"][aria-label="${needsLabel}"]`)?.click();
    expect(held.settlerNeeds).toBe(true);
    expect(row(custom.needsRate.label)?.hasAttribute('inert')).toBe(false);
    expect(held.custom.needsRate).toBe(150);
    expect(summary()).toContain(`${custom.needsRate.label}: 150%`);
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
