// @vitest-environment jsdom

import { createHistory } from '@open-northland/editor/history';
import {
  commitScriptEdit,
  deleteFromScript,
  type PlaceKind,
  scriptIndex,
  setThingLabel,
} from '@open-northland/editor/rules';
import type { Place, ScriptDocument } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openWithScript, rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import { loadEditorMessages } from '../../../../src/i18n/index.js';
import { ruleReading } from '../../../../src/reading/reading.js';
import {
  createThingTab,
  listChange,
  type ThingActions,
  type ThingTab,
} from '../../../../src/stages/rules/things/tab.js';
import { STORED_NAMES, stubRulesLayout } from '../../../support/rules-stage.js';

const KINDS: readonly PlaceKind[] = ['point', 'area', 'square'];
const SECTION = { title: 'Lista', add: { icon: '', name: 'Miejsce', hint: 'Nowe miejsce.' }, none: 'Brak.' };

/** A frame over the fixture's places with a detail that logs where it puts the keyboard. */
async function frame() {
  const words = await loadEditorMessages('pol');
  const { model } = openWithScript(rulesScript());
  const history = createHistory();
  const index = scriptIndex(model.main);
  const reading = ruleReading(model, model.main, index, STORED_NAMES, words);
  const toasts: string[] = [];
  const focused: string[] = [];
  const shown: (string | null)[] = [];
  let naming: { close(): void } | null = null;
  let actions: ThingActions | null = null;
  const script = (): ScriptDocument => model.main.script;
  const tab: ThingTab<Place> = createThingTab<PlaceKind, Place>(
    {
      words,
      reading,
      index,
      script,
      commit: (edit) => commitScriptEdit(model, history, edit),
      toast: (text) => toasts.push(text),
      scale: () => 1,
      frame: () => document.body,
      reveal: () => {},
    },
    (given) => {
      actions = given;
      return {
        label: 'Lista',
        kinds: KINDS,
        sections: { point: SECTION, area: SECTION, square: SECTION, route: SECTION },
        sources: (of) => [of.places],
        kindOf: (place) => place.kind,
        row: (place) => ({ name: place.label ?? place.id, detail: '' }),
        refusal: () => null,
        add: () => {
          naming = { close: () => (naming = null) };
        },
        detail: {
          element: document.createElement('div'),
          show: (place) => shown.push(place?.id ?? null),
          focusName: (place) => focused.push(`name ${place.id}`),
          focusOpened: (place) => focused.push(`opened ${place.id}`),
          focusChanged: (_was, place) => focused.push(`changed ${place.id}`),
          focusRule: (rule) => {
            focused.push(`rule ${rule}`);
            return true;
          },
        },
        changed: (before, now) =>
          before.places === now.places ? null : listChange(before.places, now.places),
        deleting: (place) => ({
          title: `Usunąć ${place.id}?`,
          confirm: 'Usuń',
          deleted: `Usunięto ${place.id}.`,
          lines: words.rules.places.deleting.lines,
          notes: [],
          computer: words.rules.places.deleting.computer,
        }),
        documents: () => [],
        dialog: () => naming,
      };
    },
  );
  document.body.append(tab.list, tab.detail);
  tab.show(true);
  if (actions === null) throw new Error('no actions');
  const acts: ThingActions = actions;
  return { model, history, tab, toasts, focused, shown, words, actions: acts, open: () => naming };
}

const rows = () =>
  [...document.querySelectorAll<HTMLElement>('.editor-things__row')].map((row) => row.dataset.id);
const dialogTitle = () => document.querySelector('dialog[open] h2')?.textContent;

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the frame of a tab of things', () => {
  it('groups the things by kind, counts their rules and chooses the first', async () => {
    const { tab, shown } = await frame();
    expect(rows()).toEqual(['p1', 'a1', 'a2', 'sq1']);
    expect(document.querySelector('[data-id="a1"] .editor-things__state')?.textContent).toBe('1 reguła');
    expect([tab.chosen()?.id, shown.at(-1)]).toEqual(['p1', 'p1']);
  });

  it('asks before deleting what a computer plan names, and leaves the next thing of its list chosen', async () => {
    const { model, tab, toasts, actions } = await frame();
    expect(actions.listed('area').map((place) => place.id)).toEqual(['a1', 'a2']);
    tab.open('a1');
    expect(actions.chosen()?.id).toBe('a1');
    // a1 has a line; a2 none, but seat 1's plan defends it: both ask, the second naming the plan.
    actions.delete('a2');
    expect(document.querySelector('dialog[open]')?.textContent).toContain(
      'Plan komputera (gracz 1 (czerwony)) straci to miejsce',
    );
    const confirm = [...document.querySelectorAll('dialog[open] button')].find(
      (button) => button.textContent === 'Usuń',
    );
    (confirm as HTMLElement).click();
    expect(model.main.script.places.map((place) => place.id)).toEqual(['p1', 'a1', 'sq1']);
    expect([toasts.at(-1), tab.chosen()?.id]).toEqual(['Usunięto a2.', 'a1']);
  });

  it('takes an undo that took a thing away to the one beside it, and a rename to the thing', async () => {
    const { model, history, tab, focused } = await frame();
    const before = model.main.script;
    commitScriptEdit(model, history, setThingLabel(before, 'a1', 'Wieś'));
    expect(
      tab.travelled(before, model.main.script, { before: before, now: model.main.script }, true, null),
    ).toBe(true);
    expect(focused.at(-1)).toBe('changed a1');
    // A step that also changed a rule goes to the rule list while the author is elsewhere.
    expect(
      tab.travelled(model.main.script, before, { before: model.main.script, now: before }, false, 'r2'),
    ).toBe(false);
    const named = model.main.script;
    commitScriptEdit(model, history, deleteFromScript(named, 'a1'));
    tab.travelled(named, model.main.script, { before: named, now: model.main.script }, true, null);
    expect(tab.chosen()?.id).toBe('a2');
  });

  it('closes a dialog its own picks opened when the stage goes', async () => {
    const { tab, open } = await frame();
    (document.querySelector('.editor-things__add') as HTMLElement).click();
    (document.querySelector('.editor-things__kind') as HTMLElement).click();
    expect(open()).not.toBeNull();
    tab.dispose();
    expect(open()).toBeNull();
    expect(dialogTitle()).toBeUndefined();
  });
});
