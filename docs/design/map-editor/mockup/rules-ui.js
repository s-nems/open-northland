// State the parts of the Rules stage share: what is selected and the list filters.

import { bus, change } from './state.js';

// `selected`: { type: 'rule' | 'place' | 'group' | 'recipes', id } or null.
// `picked`: ids of rules chosen for a bulk action. `focusField`: what to focus once the rule is drawn.
export const ui = { ctx: null, tab: 'rules', query: '', filters: new Set(), uses: '', selected: null, picked: new Set(), originals: false, pick: null, focusField: null, endingOpen: false };

export const edit = (label, apply) => change(label, apply, 'rules');

export function select(type, id = null) {
  ui.selected = type === null ? null : { type, id };
  if (type === 'rule') ui.tab = 'rules';
  if (type === 'place') ui.tab = 'places';
  if (type === 'group') ui.tab = 'groups';
  bus.emit('rules-select');
}

export const selectedOf = (type) => (ui.selected?.type === type ? ui.selected.id : null);
