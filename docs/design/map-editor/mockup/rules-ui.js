// State the parts of the Rules stage share: what is selected, the list filters, and one way to
// change rules so that every change is an undo step.

import { bus, project, touchRules } from './state.js';

// `selected`: { type: 'rule' | 'place' | 'group' | 'recipes', id } or null.
export const ui = { ctx: null, tab: 'rules', query: '', filters: new Set(), uses: '', selected: null, originals: false, pick: null };

const SAVED_KEYS = ['rules', 'folders', 'places', 'groups', 'ending'];
const capture = () => structuredClone(Object.fromEntries(SAVED_KEYS.map((key) => [key, project[key]])));
const restore = (saved) => Object.assign(project, structuredClone(saved));

export function edit(label, change) {
  const commit = ui.ctx.record(label, capture, restore);
  change();
  commit();
  touchRules();
}

export function select(type, id = null) {
  ui.selected = type === null ? null : { type, id };
  if (type === 'rule') ui.tab = 'rules';
  if (type === 'place') ui.tab = 'places';
  if (type === 'group') ui.tab = 'groups';
  bus.emit('rules-select');
}

export const selectedOf = (type) => (ui.selected?.type === type ? ui.selected.id : null);
