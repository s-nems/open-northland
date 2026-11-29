import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, touchesScope } from '@open-northland/editor/model';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setAttribute, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { keyboardFocusWithin, lineWalk } from '../../../shell/keys.js';
import type { MapNames } from '../names.js';
import type { ContentChoices, MapChoice } from './choices.js';
import { createDemobilizedForm } from './demobilized-form.js';
import { createDropsForm } from './drops-form.js';
import type { AddonForm, FormMap, FormPoint } from './form.js';
import { createGearForm } from './gear-form.js';
import { createHeroesForm } from './heroes-form.js';
import { createModeForm } from './mode-form.js';
import { createSiegeForm } from './siege-form.js';
import './addons.css';

/** The add-ons a map switches on, in the order the tab lists them. */
const ADDONS = ['siege', 'gearSchedule', 'heroes', 'deathDrops', 'demobilizedStart', 'mode'] as const;
export type Addon = (typeof ADDONS)[number];
/** The add-ons the editor shows but keeps as the map holds them: the siege's design is to change, and a
 *  siege written now would not fit it. */
const LOCKED: ReadonlySet<Addon> = new Set(['siege']);

export interface AddonsTabDeps {
  readonly words: EditorMessages['rules']['addons'];
  readonly shell: EditorMessages['shell'];
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly choices: ContentChoices;
  /** The maps the game lists, which a mode may be of. */
  readonly maps: readonly MapChoice[];
  readonly names: MapNames;
  readonly toast: (text: string) => void;
  readonly openPlayers: () => void;
  /** The map the forms pick their points on and draw them on while one shows. */
  readonly map: FormMap & { show(points: readonly FormPoint[]): void };
  /** The „Mapy podrzędne” list, which stands under the add-ons. */
  readonly subMaps: HTMLElement;
}

/** The Mechaniki tab: the list of add-ons in the left column, the chosen one's form in the right. */
export interface AddonsTab {
  readonly list: HTMLElement;
  readonly detail: HTMLElement;
  /** Choose add-on `addon` and put the keyboard in its form. */
  open(addon: Addon): void;
  dispose(): void;
}

/**
 * The list of add-ons, each with its state, one tab stop walked with the arrows, Home and End once
 * the keyboard put the focus there, then the map's sub-maps; the chosen add-on's form beside them.
 * Each form is made when it is first chosen. All follow the main map's documents, undo included.
 */
export function createAddonsTab(deps: AddonsTabDeps): AddonsTab {
  const { words, model, scope } = deps;
  const list = element('div', 'editor-rules__panel editor-addons');
  const heading = element('h3', 'on-section');
  write(heading, words.heading);
  const intro = element('p', 'editor-note');
  write(intro, words.intro);
  const rows = element('ul', 'editor-addons__list');
  rows.setAttribute('aria-label', words.listLabel);
  const ore = element('p', 'editor-note');
  write(ore, words.oreNote);
  list.append(heading, intro, rows, ore, deps.subMaps);

  // The mode is the map's in the menu, which the main map holds, as it holds how the match ends.
  const listed: readonly Addon[] =
    scope.subMap === null ? ADDONS : ADDONS.filter((addon) => addon !== 'mode');
  const detail = element('div', 'editor-addons__detail');
  const makers: Readonly<Record<Addon, () => AddonForm>> = {
    siege: () => createSiegeForm(deps),
    gearSchedule: () => createGearForm(deps),
    heroes: () => createHeroesForm(deps),
    deathDrops: () => createDropsForm(deps),
    demobilizedStart: () => createDemobilizedForm(deps),
    mode: () => createModeForm(deps),
  };
  const forms = new Map<Addon, AddonForm>();
  const formOf = (addon: Addon): AddonForm => {
    const made = forms.get(addon);
    if (made !== undefined) return made;
    const form = makers[addon]();
    forms.set(addon, form);
    detail.append(form.element);
    return form;
  };

  let chosen: Addon = 'siege';
  const entries = listed.map((addon) => {
    const control = button('editor-addons__row');
    const mark = element('i', 'editor-addons__mark');
    const name = element('b', '');
    write(name, words.kinds[addon].name);
    const note = element('small', '');
    write(note, words.kinds[addon].note);
    const state = element('span', 'editor-addons__state');
    const stateText = element('span', '');
    if (LOCKED.has(addon)) state.append(element('span', '', GLYPH.lock));
    state.append(stateText);
    control.append(mark, name, note, state);
    control.addEventListener('click', () => choose(addon));
    const item = element('li', '');
    item.append(control);
    rows.append(item);
    return { addon, control, mark, state: stateText };
  });
  const keyboardFocused = keyboardFocusWithin(rows);
  rows.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const next = listed[lineWalk(event.key, listed.indexOf(chosen), listed.length) ?? -1];
    if (next === undefined) return;
    event.preventDefault();
    choose(next);
    entries.find((entry) => entry.addon === next)?.control.focus();
  });

  function choose(addon: Addon): void {
    chosen = addon;
    draw();
  }
  /** What the list says of an add-on: off, or on with the count of what it holds. */
  function stateOf(addon: Addon): string {
    const { siege, gearSchedule, heroes, deathDrops, demobilizedStart } = scope.script.modules;
    switch (addon) {
      case 'siege':
        return siege === undefined
          ? words.stateOff
          : formatMessage(words.siegeState, { count: siege.attacks.launches.length });
      case 'gearSchedule':
        return gearSchedule === undefined
          ? words.stateOff
          : formatMessage(words.gearState, { count: gearSchedule.steps.length });
      case 'heroes':
        return heroes === undefined
          ? words.stateOff
          : formatMessage(words.heroesState, { count: heroes.placed.length });
      case 'deathDrops':
        return deathDrops === undefined
          ? words.stateOff
          : formatMessage(words.dropsState, { count: deathDrops.withheldSeats.length });
      case 'demobilizedStart':
        return demobilizedStart === undefined ? words.stateOff : words.stateOn;
      case 'mode': {
        const mode = model.meta.listing.mode;
        if (mode === undefined) return words.stateOff;
        if (mode.of === undefined) return words.ownRulesState;
        const { of } = mode;
        const map = deps.maps.find((each) => each.id === of)?.title ?? of;
        return formatMessage(words.modeState, { map });
      }
    }
  }
  function draw(): void {
    for (const { addon, control, mark, state } of entries) {
      const current = addon === chosen;
      const text = stateOf(addon);
      setAttribute(control, 'aria-current', String(current));
      setAttribute(control, 'tabindex', current ? '0' : '-1');
      setAttribute(mark, 'data-on', String(text !== words.stateOff));
      write(state, LOCKED.has(addon) ? words.lockedState : text);
    }
    formOf(chosen);
    for (const [addon, form] of forms) {
      setHidden(form.element, addon !== chosen);
      form.show(addon === chosen);
    }
    deps.map.show(formOf(chosen).points());
  }

  const unlisten = model.listen((change) => {
    if (touchesScope(change, scope.subMap)) draw();
  });
  draw();
  return {
    list,
    detail,
    open(addon) {
      if (!listed.includes(addon)) return;
      choose(addon);
      formOf(addon).element.focus();
    },
    dispose: unlisten,
  };
}
