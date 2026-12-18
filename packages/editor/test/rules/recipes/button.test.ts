import { mapStageRefusals } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type ButtonReward, buttonReward } from '../../../src/rules/recipes/button.js';
import { CONTENT_NAMES, openedFixture } from '../../fixtures/map.js';
import { PEOPLE } from '../../fixtures/people.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Przycisk', opening: 'Przycisk pokazany', pressed: 'Przycisk naciśnięty' };
const HELP: ButtonReward = {
  player: 0,
  trigger: { kind: 'time', seconds: 120 },
  text: 'Na pomoc',
  icon: 'horn',
  pinned: true,
  reward: { kind: 'goods', good: 'sword', amount: 5 },
  repeat: false,
  cooldownSeconds: null,
};

describe('„Przycisk: kliknij i dostań”', () => {
  it('shows a new button once the trigger holds, and rewards one press, after which it goes', () => {
    const { model } = openWithScript(rulesScript());
    const { script, texts } = swapped(model, buttonReward(model, null, HELP, NAMES, PEOPLE));
    const button = script.buttons?.at(-1);
    expect(button).toEqual({ id: 'bt1', text: button?.text, icon: 'horn', pinned: true, once: true });
    expect(texts.texts[button?.text ?? 't0']).toEqual({ pol: 'Na pomoc' });
    const [opening, pressed] = script.folders.at(-1)?.rules ?? [];
    expect(opening).toMatchObject({
      label: 'Przycisk pokazany',
      active: true,
      conditions: [{ kind: 'timePassed', seconds: 120 }],
      actions: [
        { kind: 'showButton', button: 'bt1', seat: 0 },
        { kind: 'switchOnRule', rule: pressed?.id },
      ],
    });
    expect(pressed).toEqual({
      id: pressed?.id,
      label: 'Przycisk naciśnięty',
      require: 'all',
      conditions: [{ kind: 'buttonPressed', button: 'bt1', seat: 0 }],
      actions: [{ kind: 'addGoodsToStock', seat: 0, good: 'sword', amount: 5 }],
    });
  });

  it('rewards every press of a button that gives again, with no pause but its own wait', () => {
    const { model } = openWithScript(rulesScript());
    const values = { ...HELP, hint: 'Pięć mieczy', repeat: true, cooldownSeconds: 60 };
    const { script, texts } = swapped(model, buttonReward(model, null, values, NAMES, PEOPLE));
    const button = script.buttons?.at(-1);
    expect(button).not.toHaveProperty('once');
    expect(button?.cooldownSeconds).toBe(60);
    expect(texts.texts[button?.hint ?? 't0']).toEqual({ pol: 'Pięć mieczy' });
    const pressed = script.folders.at(-1)?.rules[1];
    // A press paces the repeats: the editor's pause would lose the presses made during it.
    expect(pressed?.repeat).toBe(true);
    expect(pressed?.conditions).toEqual([{ kind: 'buttonPressed', button: 'bt1', seat: 0 }]);
    // The recipe adds no refusal of the identities or references to those the fixture holds.
    const { map } = openedFixture();
    const refused = (main: typeof map.main) =>
      mapStageRefusals({ ...map, main }, null, CONTENT_NAMES).filter(
        ({ stage }) => stage === 'identity' || stage === 'references',
      );
    const before = refused({ ...map.main, script: rulesScript() });
    expect(refused({ ...map.main, script, texts })).toEqual(before);
  });

  it('gives the button the price a press costs', () => {
    const { model } = openWithScript(rulesScript());
    const cost = [{ good: 'wood', amount: 40 }];
    const { script } = swapped(model, buttonReward(model, null, { ...HELP, cost }, NAMES, PEOPLE));
    expect(script.buttons?.at(-1)?.cost).toEqual(cost);
  });

  it('refuses a wait on a button that gives once', () => {
    const { model } = openWithScript(rulesScript());
    expect(() => buttonReward(model, null, { ...HELP, cooldownSeconds: 30 }, NAMES, PEOPLE)).toThrow(
      RangeError,
    );
  });
});
