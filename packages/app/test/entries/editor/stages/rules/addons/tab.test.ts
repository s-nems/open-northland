// @vitest-environment jsdom

import type { ScriptDocument } from '@open-northland/data/map-format';
import { createHistory, type History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { siegeScript } from '../../../../../../../editor/test/fixtures/siege.js';
import type { ContentChoices } from '../../../../../../src/entries/editor/stages/rules/addons/choices.js';
import type { ContentNames } from '../../../../../../src/entries/editor/stages/rules/content-names.js';
import { createRulesStage } from '../../../../../../src/entries/editor/stages/rules/stage.js';
import { type EditorMessages, loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';
import { focusArrivesBy, pressOnFocus } from '../../../../../support/keyboard-focus.js';

const CONTENT: ContentNames = {
  content: (_kind, name) => name,
  building: (house) => house,
  stance: (stance) => stance,
  sound: () => undefined,
};
const CHOICES: ContentChoices = { tribes: [], fighters: [], buildings: [], ships: [], carts: [] };

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

interface Opened {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
}

/** The Rules stage over `script`, on its Dodatki tab. */
async function open(script: ScriptDocument): Promise<Opened> {
  const words = await loadEditorMessages('pol');
  const { model } = openWithScript(script);
  const history = createHistory();
  const stage = createRulesStage({
    words,
    model,
    history,
    content: CONTENT,
    choices: CHOICES,
    frame: () => document.body,
    scale: () => 1,
  });
  document.body.append(stage.element);
  const tab = [...document.querySelectorAll('.editor-rules__tabs .on-tab')].at(-1);
  tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return { words, model, history };
}

const switchOf = () => {
  const found = document.querySelector<HTMLButtonElement>('.editor-addon__switch .on-switch');
  if (found === null) throw new Error('no siege switch');
  return found;
};
const input = (key: string) => {
  const found = document.querySelector<HTMLInputElement>(`input[data-key="${key}"]`);
  if (found === null) throw new Error(`no field ${key}`);
  return found;
};
/** Types `text` into field `key` and leaves it, which commits it. */
const type = (key: string, text: string) => {
  const field = input(key);
  field.value = text;
  field.dispatchEvent(new Event('change'));
};
const siegeOf = (model: MapModel) => model.main.script.modules.siege;
const refusals = () =>
  [...document.querySelectorAll<HTMLElement>('.editor-addon__status')]
    .filter((line) => !line.hidden)
    .map((line) => line.textContent);

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', NoResizes);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Dodatki tab', () => {
  it('lists the add-ons with their state and opens the siege form beside them', async () => {
    const { words } = await open(siegeScript());
    const rows = [...document.querySelectorAll('.editor-addons__row')];
    expect(rows.map((row) => row.querySelector('b')?.textContent)).toEqual([
      'Oblężenie',
      'Dostawy uzbrojenia w czasie',
      'Bohaterowie',
      'Łupy po poległych',
      'Start bez wojska',
      'Tryb tej mapy',
    ]);
    expect(rows[0]?.querySelector('.editor-addons__state')?.textContent).toBe('włączone · starty: 2');
    expect(rows[0]?.getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('.editor-addon__title')?.textContent).toBe(
      words.rules.addons.kinds.siege.name,
    );
    expect(input('guardBase').value).toBe('100');
    expect(input('launches.1.atSeconds').value).toBe('60:00');
  });

  it('walks the add-ons with the arrows once the keyboard put the focus there, each beside its form', async () => {
    const { words } = await open(siegeScript());
    const rows = () => [...document.querySelectorAll<HTMLButtonElement>('.editor-addons__row')];
    focusArrivesBy('keyboard');
    rows()[0]?.focus();
    expect(pressOnFocus('ArrowDown')).toBe(true);
    expect(rows().map((row) => row.getAttribute('aria-current'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(document.activeElement).toBe(rows()[1]);
    const shown = [...document.querySelectorAll<HTMLElement>('.editor-addons__detail > *')].filter(
      (node) => !node.hidden,
    );
    expect(shown.map((node) => node.textContent)).toEqual([
      `${words.rules.addons.notBuiltTitle}${words.rules.addons.notBuilt}`,
    ]);
    expect(pressOnFocus('End')).toBe(true);
    expect(rows().at(-1)?.getAttribute('aria-current')).toBe('true');
  });

  it('switches a new siege on as one undo step, and shows it off again after undo', async () => {
    const { model, history } = await open(rulesScript());
    expect(switchOf().getAttribute('aria-checked')).toBe('false');
    expect(input('guardBase').disabled).toBe(true);
    switchOf().click();
    expect(siegeOf(model)?.stronghold.seat).toBe(2);
    expect(history.nextUndo?.name.key).toBe('rules.addons.siege.steps.on');
    expect(input('guardBase').disabled).toBe(false);
    history.undo();
    expect(siegeOf(model)).toBeUndefined();
    expect(switchOf().getAttribute('aria-checked')).toBe('false');
  });

  it('keeps the values of a siege switched off for the session, and writes them when it is on again', async () => {
    const { model } = await open(siegeScript());
    type('guardBase', '75');
    switchOf().click();
    expect(siegeOf(model)).toBeUndefined();
    expect(input('guardBase').value).toBe('75');
    switchOf().click();
    expect(siegeOf(model)?.guard.base).toBe(75);
  });

  it('takes the nearest bound for a value outside it, and puts back what the map holds on Esc', async () => {
    const { model } = await open(siegeScript());
    type('guardBase', '9999');
    expect(siegeOf(model)?.guard.base).toBe(2000);
    expect(input('guardBase').value).toBe('2000');
    const field = input('guardBase');
    field.value = '50';
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(field.value).toBe('2000');
  });

  it('says why a launch cannot take a time another launch has, and keeps the launches as they were', async () => {
    const { model, words } = await open(siegeScript());
    type('launches.0.atSeconds', '60:00');
    expect(refusals()).toEqual([words.rules.addons.siege.refusals.sameTime]);
    expect(siegeOf(model)?.attacks.launches.map((launch) => launch.atSeconds)).toEqual([1800, 3600]);
    type('launches.0.atSeconds', '70:00');
    expect(refusals()).toEqual([]);
    expect(input('launches.0.atSeconds').value).toBe('60:00');
    expect(input('launches.1.atSeconds').value).toBe('70:00');
  });

  it("writes a notice's line into the map's texts in the map's language", async () => {
    const { model } = await open(siegeScript());
    expect(input('attackNotice.title').value).toBe('Witaj');
    expect(input('landingNotice.detail').disabled).toBe(true);
    type('landingNotice.title', 'Statki!');
    const notice = siegeOf(model)?.landings?.notice;
    expect(notice).toEqual({ title: 't2' });
    expect(model.main.strings.texts.t2).toEqual({ pol: 'Statki!' });
    expect(input('landingNotice.detail').disabled).toBe(false);
  });
});
