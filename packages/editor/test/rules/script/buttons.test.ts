import {
  MISSION_BUTTON_MAX_COOLDOWN_SECONDS,
  MISSION_BUTTON_MAX_COST_GOODS,
  MISSION_BUTTONS,
} from '@open-northland/data';
import type { ButtonId, ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  addButton,
  deleteButton,
  NEW_BUTTON_ICON,
  setButton,
  writeButtonText,
} from '../../../src/rules/script/buttons.js';
import { ruleOf, withRule } from '../../../src/rules/script/rules.js';
import { setThingLabel } from '../../../src/rules/script/things.js';
import { textUses } from '../../../src/texts/uses.js';
import { openedFixture } from '../../fixtures/map.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const strings = () => openedFixture().map.main.texts;
const briefing = () => openedFixture().map.main.briefing;

/** The fixture with button bt1 reading „Na pomoc” (t2) with hover text t3, a rule r2 that shows it to
 *  seat 0 and a rule r3 that waits for seat 0 to press it. */
function withButton(): { readonly script: ScriptDocument; readonly texts: TextsDocument } {
  const base = strings();
  const texts = { ...base, texts: { ...base.texts, t2: { pol: 'Na pomoc' }, t3: { pol: 'Wzywa wojsko' } } };
  let script: ScriptDocument = {
    ...rulesScript(),
    buttons: [{ id: 'bt1', text: 't2', hint: 't3', icon: 'horn', once: true }],
  };
  script = withRule(script, 'r2', (rule) => ({
    ...rule,
    actions: [...rule.actions, { kind: 'showButton', button: 'bt1', seat: 0 }],
  }));
  script = withRule(script, 'r3', (rule) => ({
    ...rule,
    conditions: [{ kind: 'buttonPressed', button: 'bt1', seat: 0 }],
  }));
  return { script, texts };
}

describe('the buttons of the script', () => {
  it('adds a button under the next free id with its caption as a new text, and refuses past the last', () => {
    const made = addButton(rulesScript(), strings(), 'pol', '  Na pomoc ', { label: 'Pomoc' });
    expect(made).toMatchObject({ id: 'bt1', refused: null });
    expect(made.script.buttons).toEqual([{ id: 'bt1', label: 'Pomoc', text: 't2', icon: NEW_BUTTON_ICON }]);
    expect(made.records.get('t2')).toEqual({ before: undefined, after: { pol: 'Na pomoc' } });
    expect(made.step.key).toBe('rules.steps.newButton');
    expect(canonicalScript(made.script)).toStrictEqual(made.script);
    expect(setThingLabel(made.script, 'bt1', 'Rada').script.buttons?.[0]?.label).toBe('Rada');
    expect(() => addButton(rulesScript(), strings(), 'pol', ' ')).toThrow(RangeError);

    const full: ScriptDocument = {
      ...rulesScript(),
      buttons: Array.from({ length: MISSION_BUTTONS }, (_, n) => ({
        id: `bt${n + 1}` as ButtonId,
        text: 't1',
        icon: 'star',
      })),
    };
    const refused = addButton(full, strings(), 'pol', 'Jeszcze jeden');
    expect(refused).toMatchObject({ id: null, refused: 'listFull' });
    expect(refused.script).toBe(full);
    expect(refused.records.size).toBe(0);
  });

  it('sets a picture, the shortcut row, a press that takes it away and a wait, each its own step', () => {
    const { script } = withButton();
    const icon = setButton(script, 'bt1', { setting: 'icon', value: 'sword' });
    expect(icon.script.buttons?.[0]?.icon).toBe('sword');
    expect(icon.step.key).toBe('rules.steps.buttonIcon');
    const pinned = setButton(icon.script, 'bt1', { setting: 'pinned', value: true });
    const again = setButton(pinned.script, 'bt1', { setting: 'once', value: false });
    const waits = setButton(again.script, 'bt1', { setting: 'cooldownSeconds', value: 30 });
    expect(waits.script.buttons?.[0]).toEqual({
      id: 'bt1',
      text: 't2',
      hint: 't3',
      icon: 'sword',
      pinned: true,
      cooldownSeconds: 30,
    });
    expect(canonicalScript(waits.script)).toStrictEqual(waits.script);
    const plain = setButton(waits.script, 'bt1', { setting: 'cooldownSeconds', value: null });
    expect(plain.script.buttons?.[0]).not.toHaveProperty('cooldownSeconds');
    expect(setButton(plain.script, 'bt1', { setting: 'pinned', value: true }).script).toBe(plain.script);
    const tooLong = MISSION_BUTTON_MAX_COOLDOWN_SECONDS + 1;
    expect(() => setButton(script, 'bt1', { setting: 'cooldownSeconds', value: tooLong })).toThrow(
      RangeError,
    );
    expect(() => setButton(script, 'bt1', { setting: 'cooldownSeconds', value: 0 })).toThrow(RangeError);
    expect(() => setButton(script, 'bt9', { setting: 'icon', value: 'sword' })).toThrow('no button bt9');
  });

  it('sets a cost as its own step, kept in the order of the format and taken off by none', () => {
    const { script } = withButton();
    const waits = setButton(script, 'bt1', { setting: 'cooldownSeconds', value: 30 }).script;
    const priced = setButton(waits, 'bt1', {
      setting: 'cost',
      value: [
        { good: 'sword', amount: 40 },
        { good: 'wood', amount: 5 },
      ],
    });
    expect(priced.step.key).toBe('rules.steps.buttonCost');
    expect(priced.script.buttons?.[0]).toEqual({
      id: 'bt1',
      text: 't2',
      hint: 't3',
      icon: 'horn',
      once: true,
      cooldownSeconds: 30,
      cost: [
        { good: 'sword', amount: 40 },
        { good: 'wood', amount: 5 },
      ],
    });
    expect(canonicalScript(priced.script)).toStrictEqual(priced.script);
    // Another setting keeps the cost.
    const pinned = setButton(priced.script, 'bt1', { setting: 'pinned', value: true });
    expect(pinned.script.buttons?.[0]?.cost).toEqual(priced.script.buttons?.[0]?.cost);
    const same = [
      { good: 'sword', amount: 40 },
      { good: 'wood', amount: 5 },
    ];
    expect(setButton(priced.script, 'bt1', { setting: 'cost', value: same }).script).toBe(priced.script);
    for (const free of [null, []])
      expect(
        setButton(priced.script, 'bt1', { setting: 'cost', value: free }).script.buttons?.[0],
      ).not.toHaveProperty('cost');

    const many = Array.from({ length: MISSION_BUTTON_MAX_COST_GOODS + 1 }, (_, at) => ({
      good: `good${at}`,
      amount: 1,
    }));
    for (const value of [many, [...same, { good: 'sword', amount: 1 }], [{ good: 'wood', amount: 0 }]])
      expect(() => setButton(script, 'bt1', { setting: 'cost', value })).toThrow(RangeError);
  });

  it('writes the caption over its own text and keeps it when emptied', () => {
    const { script, texts } = withButton();
    const scope = { script, texts, briefing: briefing() };
    const edit = writeButtonText(scope, 'bt1', 'text', 'pol', 'Wezwij wojsko');
    expect(edit.script).toBe(script);
    expect(edit.records.get('t2')).toEqual({ before: { pol: 'Na pomoc' }, after: { pol: 'Wezwij wojsko' } });
    expect(edit.step.key).toBe('rules.steps.buttonText');
    const emptied = writeButtonText(scope, 'bt1', 'text', 'pol', '  ');
    expect(emptied.script).toBe(script);
    expect(emptied.records.size).toBe(0);
  });

  it('gives a hover text a new text of its own, and an emptied one goes with its record', () => {
    const { script, texts } = withButton();
    const without: ScriptDocument = { ...script, buttons: [{ id: 'bt1', text: 't2', icon: 'horn' }] };
    const scope = { script: without, texts, briefing: briefing() };
    const written = writeButtonText(scope, 'bt1', 'hint', 'pol', 'Kosztuje nic');
    expect(written.script.buttons?.[0]?.hint).toBe('t4');
    expect(written.records.get('t4')).toEqual({ before: undefined, after: { pol: 'Kosztuje nic' } });
    expect(canonicalScript(written.script)).toStrictEqual(written.script);

    const gone = writeButtonText({ script, texts, briefing: briefing() }, 'bt1', 'hint', 'pol', '');
    expect(gone.script.buttons?.[0]).not.toHaveProperty('hint');
    expect(gone.records.get('t3')).toEqual({ before: { pol: 'Wzywa wojsko' }, after: undefined });
    expect(gone.step.key).toBe('rules.steps.buttonHint');
  });

  it('counts the caption and the hover text among the uses of the map texts', () => {
    const { script, texts } = withButton();
    const uses = textUses({ script, texts, briefing: briefing() });
    expect(uses.get('t2')).toEqual([{ kind: 'button', button: 'bt1', field: 'text' }]);
    expect(uses.get('t3')).toEqual([{ kind: 'button', button: 'bt1', field: 'hint' }]);
  });

  it('deletes a button, empties every line that names it, and takes its texts nothing else names', () => {
    const { script, texts } = withButton();
    // The opening rule's info line names the caption too, so the caption stays.
    const shared = withRule(script, 'r1', (rule) => ({
      ...rule,
      actions: [...rule.actions, { kind: 'showInfoText', seat: 0, infoLine: 0, text: 't2' } as const],
    }));
    const edit = deleteButton({ script: shared, texts, briefing: briefing() }, 'bt1');
    expect(edit.script.buttons).toBeUndefined();
    expect('buttons' in edit.script).toBe(false);
    expect(ruleOf(edit.script, 'r2').actions.at(-1)).toEqual({ kind: 'showButton', button: null, seat: 0 });
    expect(ruleOf(edit.script, 'r3').conditions).toEqual([{ kind: 'buttonPressed', button: null, seat: 0 }]);
    expect(edit.step.key).toBe('rules.steps.deleteButton');
    expect([...edit.records.keys()]).toEqual(['t3']);

    const two: ScriptDocument = {
      ...script,
      buttons: [...(script.buttons ?? []), { id: 'bt2', text: 't2', icon: 'star' }],
    };
    const kept = deleteButton({ script: two, texts, briefing: briefing() }, 'bt1');
    expect(kept.script.buttons).toEqual([{ id: 'bt2', text: 't2', icon: 'star' }]);
    expect(kept.records.has('t2')).toBe(false);
  });
});
