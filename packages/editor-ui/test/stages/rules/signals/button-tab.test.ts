// @vitest-environment jsdom

import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../editor/test/fixtures/rules.js';
import type { ContentChoices } from '../../../../src/reading/choices.js';
import {
  addThing,
  buttonNamed,
  click,
  key,
  NO_CHOICES,
  openRulesStage,
  pickChoice,
  stubRulesLayout,
} from '../../../support/rules-stage.js';

/** The goods a cost may take. */
const GOODS: ContentChoices = {
  ...NO_CHOICES,
  tributeGoods: [
    { slug: 'gold', name: 'Złoto', group: false },
    { slug: 'wood', name: 'Drewno', group: false },
  ],
};

/** The fixture with button „Pomoc” captioned by t1, shown to seat 0 by r3 and pressed in r5. */
function withButton(): ScriptDocument {
  const base = rulesScript();
  return ScriptSchema.parse({
    ...base,
    buttons: [{ id: 'bt1', label: 'Pomoc', text: 't1', icon: 'horn' }],
    folders: base.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => {
        if (rule.id === 'r3')
          return { ...rule, actions: [...rule.actions, { kind: 'showButton', button: 'bt1', seat: 0 }] };
        if (rule.id === 'r5')
          return {
            ...rule,
            conditions: [...rule.conditions, { kind: 'buttonPressed', button: 'bt1', seat: 0 }],
          };
        return rule;
      }),
    })),
  });
}

async function openButtons(script: ScriptDocument = withButton(), choices: ContentChoices = NO_CHOICES) {
  const opened = await openRulesStage(script, choices);
  const tab = [...document.querySelectorAll('.on-tab')].find((each) => each.textContent?.startsWith('Akcje'));
  if (tab === undefined) throw new Error('no tab Akcje');
  click(tab);
  return opened;
}

const form = () => {
  const found = document.querySelector<HTMLElement>(
    '.editor-thing-detail:not([hidden]) > .editor-thing:not([hidden])',
  );
  if (found === null) throw new Error('no form shown');
  return found;
};
const keyed = <Node extends HTMLElement = HTMLElement>(name: string) =>
  form().querySelector<Node>(`[data-key="${name}"]`) as Node;
/** Types `text` into the field keyed `name` and keeps it with Enter. */
function type(name: string, text: string): void {
  const field = keyed<HTMLInputElement>(name);
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event('input'));
  key(field, { key: 'Enter' });
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the Akcje tab', () => {
  it('adds a button captioned by a new text as one undo step, which a deletion takes away again', async () => {
    const { model, history, stage, undoToasts } = await openButtons(rulesScript());
    addThing('Przycisk');
    expect(model.main.script.buttons).toEqual([{ id: 'bt1', text: 't2', icon: 'star', shownAtStart: true }]);
    expect(model.main.texts.texts.t2).toEqual({ pol: 'Przycisk 1' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.newButton');
    history.undo();
    stage.travelled();
    expect([model.main.script.buttons, model.main.texts.texts.t2]).toEqual([undefined, undefined]);
    history.redo();
    stage.travelled();
    click(form().querySelector('.editor-thing__head .on-button') as Element);
    expect([model.main.script.buttons, model.main.texts.texts.t2]).toEqual([undefined, undefined]);
    // Nothing names it, so it goes at once, and the toast takes it back.
    expect(undoToasts).toEqual(['Usunięto przycisk „Przycisk 1”.']);
  });

  it('writes its caption, hover text, picture, start, shortcut, once and wait, each one undo step', async () => {
    const { model, history } = await openButtons(rulesScript());
    addThing('Przycisk');
    const button = () => model.main.script.buttons?.[0];
    type('button.text', 'Wezwij pomoc');
    expect(model.main.texts.texts.t2).toEqual({ pol: 'Wezwij pomoc' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.buttonText');
    type('button.hint', 'Przybędzie trzech wojowników');
    expect(button()?.hint).toBe('t3');
    click(keyed('button.icon.shield'));
    click(keyed('button.shownAtStart'));
    expect(history.nextUndo?.name.key).toBe('rules.steps.buttonShownAtStart');
    click(keyed('button.pinned'));
    click(keyed('button.once'));
    type('button.cooldown', '1:30');
    expect(button()).toEqual({
      id: 'bt1',
      text: 't2',
      hint: 't3',
      icon: 'shield',
      pinned: true,
      once: true,
      cooldownSeconds: 90,
    });
    expect(history.nextUndo?.name.key).toBe('rules.steps.buttonCooldown');
    // An emptied hover text goes with its text; an emptied caption keeps the words it had.
    type('button.hint', '');
    expect([button()?.hint, model.main.texts.texts.t3]).toEqual([undefined, undefined]);
    type('button.text', ' ');
    expect(model.main.texts.texts.t2).toEqual({ pol: 'Wezwij pomoc' });
  });

  it('takes no Enter of an input method as the caption', async () => {
    const { model } = await openButtons(rulesScript());
    addThing('Przycisk');
    const field = keyed<HTMLInputElement>('button.text');
    field.value = 'bangzhu';
    key(field, { key: 'Enter', isComposing: true });
    expect([field.value, model.main.texts.texts.t2]).toEqual(['bangzhu', { pol: 'Przycisk 1' }]);
  });

  it('takes a cost of goods, each change of it one undo step, and reads free without one', async () => {
    const { model, history } = await openButtons(withButton(), GOODS);
    const cost = () => model.main.script.buttons?.[0]?.cost;
    const free = () => form().querySelector('.editor-thing__free:not([hidden])')?.textContent;
    expect(free()).toBe('za darmo');
    pickChoice('button.cost.add', 'Złoto', form());
    expect(cost()).toEqual([{ good: 'gold', amount: 10 }]);
    expect(history.nextUndo?.name.key).toBe('rules.steps.buttonCost');
    expect(free()).toBeUndefined();
    type('button.cost.0', '40');
    pickChoice('button.cost.add', 'Drewno', form());
    expect(cost()).toEqual([
      { good: 'gold', amount: 40 },
      { good: 'wood', amount: 10 },
    ]);
    click(buttonNamed('Usuń z kosztu: Złoto'));
    expect(cost()).toEqual([{ good: 'wood', amount: 10 }]);
    click(buttonNamed('Usuń z kosztu: Drewno'));
    expect(model.main.script.buttons?.[0]).not.toHaveProperty('cost');
    expect(free()).toBe('za darmo');
    history.undo();
    expect(cost()).toEqual([{ good: 'wood', amount: 10 }]);
  });
});
