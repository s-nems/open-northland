// @vitest-environment jsdom

import { ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  ruleNumbers as numbers,
  openRulesStage as open,
  ruleRow as row,
  searchRules as search,
  stubRulesLayout,
  listSummary as summary,
} from '../../support/rules-stage.js';

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Rules stage', () => {
  it('offers „Pokaż na mapie” beside a slot that names a place, and showing it makes no step', async () => {
    const { history, map } = await open();
    click(row(2));
    const show = document.querySelector<HTMLButtonElement>('[data-focus="conditions:0:show:area"]');
    expect(show?.getAttribute('aria-label')).toBe('Pokaż na mapie: „Wioska”');
    const step = history.nextUndo;
    click(show as Element);
    // „Wioska” lies past the fixture's small map, so the view goes to its centre.
    expect(map.placesShown()).toEqual([{ kind: 'node', hx: 20, hy: 22 }]);
    expect(history.nextUndo).toBe(step);
  });

  it('says how the match ends over the tabs, and shows the rules that give a win or a defeat', async () => {
    const { stage } = await open();
    const ending = (part: string) => document.querySelector(`.editor-rules__ending ${part}`)?.textContent;
    // Wins and defeats are counted apart: the fixture's r4 declares a player won.
    expect(ending('[data-key="ending.choice"]')).toBe('Własne reguły');
    expect(ending('.editor-rules__ending-counts')).toBe('1 reguła wygranej, 0 reguł porażkiPokaż je');
    click([...document.querySelectorAll('.editor-rules .on-tab')][1] as Element);
    // Asked from the Gracze stage, the list shows those rules with the keyboard in it.
    stage.showEnding();
    expect([numbers(), summary()]).toEqual([['4'], 'Pasuje 1 z 5']);
    expect(document.activeElement?.closest('.editor-rules__view')).not.toBeNull();
  });

  it('shows the rules with a field left empty when another stage asks, the keyboard in the list', async () => {
    const { stage } = await open();
    // `r5` sends people to a point not picked yet.
    stage.showUnfilled();
    expect([numbers(), summary()]).toEqual([['5'], 'Pasuje 1 z 5']);
    expect(document.activeElement?.closest('.editor-rules__view')).not.toBeNull();
  });

  it('opens the rule another stage names with the keyboard on the line it names', async () => {
    const { stage } = await open();
    stage.select('r4', { list: 'actions', index: 0 });
    expect(row(4).getAttribute('aria-current')).toBe('true');
    expect(document.activeElement?.closest<HTMLElement>('[data-line]')?.dataset.line).toBe('actions:0:line');
  });

  it('shows the Reguły tab for a rule another stage names while another tab was open', async () => {
    const { stage } = await open();
    const tabNamed = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('.on-tab')].find((each) =>
        each.textContent?.startsWith(name),
      );
    tabNamed('Trybuty, sygnały i liczniki')?.click();
    expect(tabNamed('Reguły')?.getAttribute('aria-selected')).toBe('false');
    stage.select('r4');
    expect(tabNamed('Reguły')?.getAttribute('aria-selected')).toBe('true');
    expect(row(4).getAttribute('aria-current')).toBe('true');
  });

  it('holds the sub-map list on a tab of its own, which draws nothing on the map', async () => {
    const { map } = await open();
    const tabNamed = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('.on-tab')].find((each) =>
        each.textContent?.startsWith(name),
      );
    const panel = () => document.querySelector('.editor-rules__sub-maps');
    expect(panel()?.hasAttribute('hidden')).toBe(true);
    tabNamed('Mapy podrzędne')?.click();
    expect(panel()?.hasAttribute('hidden')).toBe(false);
    expect(map.marks()?.places ?? []).toEqual([]);
    tabNamed('Reguły')?.click();
    expect(panel()?.hasAttribute('hidden')).toBe(true);
  });

  it('shows „Gotowe reguły” pressed while they are open, and closes them to the rule open before', async () => {
    const { words } = await open();
    const recipes = buttonNamed(words.rules.list.recipes);
    const closedNote = () =>
      document.querySelector<HTMLElement>('.editor-rules__nothing .editor-stage__note');
    expect(recipes.getAttribute('aria-pressed')).toBe('true');
    // No rule was open: closing them says nothing is open.
    click(recipes);
    expect([recipes.getAttribute('aria-pressed'), closedNote()?.hidden]).toEqual(['false', false]);
    click(recipes);
    expect([recipes.getAttribute('aria-pressed'), closedNote()?.hidden]).toEqual(['true', true]);
    click(row(3));
    expect(recipes.getAttribute('aria-pressed')).toBe('false');
    click(recipes);
    expect(row(3).getAttribute('aria-current')).toBeNull();
    click(recipes);
    expect([recipes.getAttribute('aria-pressed'), row(3).getAttribute('aria-current')]).toEqual([
      'false',
      'true',
    ]);
  });

  it("reads the map's texts and meta document again when they change", async () => {
    const base = rulesScript();
    const seats = base.seats.map((seat) => (seat.seat === 2 ? { ...seat, name: 't1' as const } : seat));
    const { model } = await open(ScriptSchema.parse({ ...base, seats }));
    // r3 waits for seat 2, named by the text t1.
    search('(witaj)');
    expect(numbers()).toContain('3');
    const strings = model.main.texts;
    model.setDocument(null, 'texts', { ...strings, texts: { ...strings.texts, t1: { pol: 'Bjørn' } } }, [
      'texts',
    ]);
    search('(bjørn)');
    expect(numbers()).toContain('3');
  });

  it("counts on the „Grupy” tab the map's groups", async () => {
    const { model } = await open();
    const count = () =>
      [...document.querySelectorAll('.editor-rules .on-tab')]
        .find((tab) => tab.firstElementChild?.textContent === 'Grupy')
        ?.querySelector('.on-tab__count')?.textContent;
    expect(count()).toBe(String(model.main.script.groups.length));
    const groups = model.main.script.groups.slice(1);
    model.setDocument(null, 'script', { ...model.main.script, groups }, ['rules']);
    expect(count()).toBe(String(groups.length));
  });

  it("counts on the „Trybuty, sygnały i liczniki” tab the map's counters with its tributes and signals", async () => {
    const { model } = await open();
    const count = () =>
      [...document.querySelectorAll('.editor-rules .on-tab')]
        .find((tab) => tab.firstElementChild?.textContent === 'Trybuty, sygnały i liczniki')
        ?.querySelector('.on-tab__count')?.textContent;
    const { tributes, signals } = model.main.script;
    const counters = [{ id: 'ct1', start: 0 }] as const;
    model.setDocument(null, 'script', { ...model.main.script, counters: [...counters] }, ['rules']);
    expect(count()).toBe(String(tributes.length + signals.length + counters.length));
  });
});
