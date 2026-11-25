import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { button, element, setAttribute, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { columnWalk, keyboardFocusWithin } from '../../../shell/keys.js';
import { notBuiltCard } from '../../../shell/panels.js';
import type { MapNames } from '../names.js';
import type { ContentChoices } from './choices.js';
import { createSiegeForm } from './siege-form.js';
import './addons.css';

/** The add-ons a map switches on (UI.md "Dodatki"), in the order the tab lists them. */
const ADDONS = ['siege', 'gearSchedule', 'heroes', 'deathDrops', 'demobilizedStart', 'mode'] as const;
type Addon = (typeof ADDONS)[number];

export interface AddonsTabDeps {
  readonly words: EditorMessages['rules']['addons'];
  readonly model: MapModel;
  readonly history: History;
  readonly choices: ContentChoices;
  readonly names: MapNames;
}

/** The Dodatki tab: the list of add-ons in the left column, the chosen one's form in the right. */
export interface AddonsTab {
  readonly list: HTMLElement;
  readonly detail: HTMLElement;
  dispose(): void;
}

/**
 * The list of add-ons, each with its state, one tab stop walked with the arrows, Home and End once
 * the keyboard put the focus there; the chosen add-on's form beside it. The siege has its form; the
 * others say theirs is being built. Both follow the main map's documents, undo included.
 */
export function createAddonsTab(deps: AddonsTabDeps): AddonsTab {
  const { words, model } = deps;
  const list = element('div', 'editor-rules__panel editor-addons');
  const heading = element('h3', 'on-section');
  write(heading, words.heading);
  const intro = element('p', 'editor-note');
  write(intro, words.intro);
  const rows = element('ul', 'editor-addons__list');
  rows.setAttribute('aria-label', words.listLabel);
  const ore = element('p', 'editor-note');
  write(ore, words.oreNote);
  list.append(heading, intro, rows, ore);

  const detail = element('div', 'editor-addons__detail');
  const siege = createSiegeForm(deps);
  const elsewhere = notBuiltCard(words.notBuiltTitle, words.notBuilt).card;
  detail.append(siege.element, elsewhere);

  let chosen: Addon = 'siege';
  const entries = ADDONS.map((addon) => {
    const control = button('editor-addons__row');
    const name = element('b', '');
    write(name, words.kinds[addon].name);
    const note = element('small', '');
    write(note, words.kinds[addon].note);
    const state = element('span', 'editor-addons__state');
    control.append(name, note, state);
    control.addEventListener('click', () => choose(addon));
    const item = element('li', '');
    item.append(control);
    rows.append(item);
    return { addon, control, state };
  });
  const keyboardFocused = keyboardFocusWithin(rows);
  rows.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const next = ADDONS[columnWalk(event.key, ADDONS.indexOf(chosen), ADDONS.length) ?? -1];
    if (next === undefined) return;
    event.preventDefault();
    choose(next);
    entries.find((entry) => entry.addon === next)?.control.focus();
  });

  function choose(addon: Addon): void {
    chosen = addon;
    draw();
  }
  function stateOf(addon: Addon): string {
    const { modules } = model.main.script;
    if (addon === 'siege' && modules.siege !== undefined)
      return formatMessage(words.siegeState, { count: modules.siege.attacks.launches.length });
    const on = addon === 'mode' ? model.meta.listing.mode !== undefined : modules[addon] !== undefined;
    return on ? words.stateOn : words.stateOff;
  }
  function draw(): void {
    for (const { addon, control, state } of entries) {
      const current = addon === chosen;
      setAttribute(control, 'aria-current', String(current));
      setAttribute(control, 'tabindex', current ? '0' : '-1');
      write(state, stateOf(addon));
    }
    setHidden(siege.element, chosen !== 'siege');
    setHidden(elsewhere, chosen === 'siege');
    siege.show();
  }

  const unlisten = model.listen((change) => {
    if (change.kind === 'document' && change.subMap === null) draw();
  });
  draw();
  return { list, detail, dispose: unlisten };
}
