import type { SubMapId } from '@open-northland/data';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, scopeOf } from '@open-northland/editor/model';
import type { ScriptDocument } from '@open-northland/map-format';
import { afterEach, beforeEach, vi } from 'vitest';
import { openWithScript } from '../../../../editor/test/fixtures/rules.js';
import type { ContentChoices } from '../../../src/editor/reading/choices.js';
import type { MapChoice } from '../../../src/editor/reading/map-choices.js';
import { createRulesStage, type RulesStage } from '../../../src/editor/stages/rules/stage.js';
import { type EditorMessages, loadEditorMessages } from '../../../src/i18n/editor/index.js';
import { stubClothing } from './clothing.js';
import { testSoundPlayer } from './game-sounds.js';
import {
  click,
  FIXTURE_GROUNDS,
  fakeMap,
  fakePlanGuest,
  NO_EQUIPMENT,
  STORED_NAMES,
  stubRulesLayout,
} from './rules-stage.js';

export { click } from './rules-stage.js';

// The Rules stage opened on its Mechaniki tab over a fixture script, and how a test works its forms.

const choice = (slug: string) => ({ slug, name: slug });
const CHOICES: ContentChoices = {
  tribes: ['viking', 'frank'].map(choice),
  soldiers: ['soldier_sword_long', 'soldier_bow_long'].map(choice),
  buildings: [],
  ships: [],
  carts: [],
  equipment: ['armor_leather', 'armor_wool', 'shoes', 'sword_long'].map(choice),
  weapons: ['spear_wooden', 'spear_iron', 'sword_long'].map(choice),
  arming: () => [],
  species: [],
  wildSpecies: [],
  jobs: [],
  ages: [],
  vehicles: [],
  goods: [],
  tributeGoods: [],
  houses: [],
  landscapes: [],
  chests: [],
  sounds: [],
  tintPalette: [],
  offersOf: () => ({ professions: [], weapons: [], unarmed: false, heroes: [], civilians: [] }),
  monsters: [],
  equipSlot: () => undefined,
};
/** The maps the fixture's game lists. */
export const MAPS: readonly MapChoice[] = [
  { id: 'fjord', title: 'Fiord' },
  { id: 'forteca', title: 'Forteca' },
];

export interface OpenedAddons {
  readonly words: EditorMessages['rules']['addons'];
  readonly model: MapModel;
  readonly history: History;
  readonly stage: RulesStage;
  readonly toasts: string[];
  readonly stages: string[];
}

/** Stubs what jsdom lacks for the forms, and clears the page after each test. */
export function useAddonsPage(): void {
  beforeEach(stubRulesLayout);
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });
}

export const tabs = () => [...document.querySelectorAll<HTMLButtonElement>('.editor-tabs .on-tab')];

/** The Rules stage over `script`, on its Mechaniki tab with the add-on at `addon` of its list chosen,
 *  the game listing `maps`; on the fixture's sub-map `subMap` where one is given. */
export async function openAddons(
  script: ScriptDocument,
  addon = 0,
  maps: readonly MapChoice[] = MAPS,
  subMap: SubMapId | null = null,
): Promise<OpenedAddons> {
  const words = await loadEditorMessages('pol');
  const { model } = openWithScript(script);
  const history = createHistory();
  const toasts: string[] = [];
  const stages: string[] = [];
  const guest = fakePlanGuest();
  const stage = createRulesStage({
    words,
    model,
    scope: scopeOf(model, subMap),
    history,
    content: STORED_NAMES,
    choices: CHOICES,
    equipment: NO_EQUIPMENT,
    clothing: stubClothing(),
    grounds: FIXTURE_GROUNDS,
    maps,
    frame: () => document.body,
    mapView: () => document.body,
    scale: () => 1,
    toast: (text) => toasts.push(text),
    undo: () => history.undo(),
    openStage: (next) => stages.push(next),
    openPage: () => {},
    openPlan: () => {},
    openText: () => {},
    map: fakeMap(),
    sounds: testSoundPlayer(),
    housePicture: () => false,
    subMaps: document.createElement('div'),
    trail: () => ({ leave() {} }),
    plan: () => guest,
    flowPresence: () => {},
    keyboardBack: () => {},
  });
  document.body.append(stage.element);
  const addons = tabs().at(-1);
  if (addons !== undefined) click(addons);
  const row = document.querySelectorAll('.editor-addons__row')[addon];
  if (row !== undefined) click(row);
  return { words: words.rules.addons, model, history, stage, toasts, stages };
}

/** The form shown now. */
export function shownForm(): HTMLElement {
  const found = document.querySelector<HTMLElement>('.editor-addons__detail > .editor-addon:not([hidden])');
  if (found === null) throw new Error('no form shown');
  return found;
}
export const switchOf = () => {
  const found = shownForm().querySelector<HTMLButtonElement>('.editor-addon__switch .on-switch');
  if (found === null) throw new Error('no switch');
  return found;
};
export const control = <Node extends HTMLElement = HTMLInputElement>(key: string): Node => {
  const found = shownForm().querySelector<Node>(`[data-key="${key}"]`);
  if (found === null) throw new Error(`no control ${key}`);
  return found;
};
export const input = (key: string) => control(key);
/** Types `text` into field `key` and leaves it, which commits it. */
export const type = (key: string, text: string) => {
  const field = input(key);
  field.value = text;
  field.dispatchEvent(new Event('change'));
};
/** What the shown form says beside its controls now. */
export const notes = () =>
  [...shownForm().querySelectorAll<HTMLElement>('.editor-fieldnote')]
    .filter((line) => !line.hidden)
    .map((line) => line.textContent);
/** The timers a form waits on: the focus that follows a retimed row. */
export const settle = () => new Promise((done) => setTimeout(done));
/** Picks the choice of the dropdown `key` whose label starts with `label`. */
export function pick(key: string, label: string): void {
  control(key).focus();
  const option = [
    ...shownForm().querySelectorAll(`[data-key="${key}"] ~ [role="listbox"] [role="option"]`),
  ].find((node) => node.textContent?.startsWith(label));
  if (option === undefined) throw new Error(`no choice ${label} in ${key}`);
  click(option);
}
