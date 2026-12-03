import { MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { type TributeReward, tributeReward } from '../../../src/rules/recipes/tribute.js';
import { PEOPLE } from '../../fixtures/people.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Trybut', opening: 'Trybut otwarty', paid: 'Trybut', tribute: 'Trybut' };
const SHOP: TributeReward = {
  buyer: 0,
  seller: 1,
  text: 'Miecze za złoto',
  price: [
    { good: 'gold', amount: 30 },
    { good: 'wood', amount: 10 },
  ],
  reward: { kind: 'goods', good: 'sword', amount: 5 },
  repeat: false,
  trigger: { kind: 'start' },
};

describe('„Trybut: zapłać i dostań”', () => {
  it('opens the tribute with its whole price at the start, and rewards the payment once', () => {
    const { model } = openWithScript(rulesScript());
    const { script, texts } = swapped(model, tributeReward(model, null, SHOP, NAMES, PEOPLE));
    const tribute = script.tributes.at(-1);
    expect(tribute).toEqual({ id: 'tr0', label: 'Trybut' });
    const [opening, paid] = script.folders.at(-1)?.rules ?? [];
    const text = opening?.actions[0]?.kind === 'openTribute' ? opening.actions[0].text : null;
    expect(texts.texts[text ?? 't0']).toEqual({ pol: 'Miecze za złoto' });
    expect(opening).toMatchObject({
      label: 'Trybut otwarty',
      active: true,
      conditions: [],
      actions: [
        { kind: 'openTribute', tribute: tribute?.id, from: 0, to: 1, text },
        { kind: 'addTributeGoods', tribute: tribute?.id, good: 'gold', amount: 30 },
        { kind: 'addTributeGoods', tribute: tribute?.id, good: 'wood', amount: 10 },
        { kind: 'switchOnRule', rule: paid?.id },
      ],
    });
    expect(paid).toEqual({
      id: paid?.id,
      label: 'Trybut',
      require: 'all',
      conditions: [{ kind: 'tributePaid', tribute: tribute?.id }],
      actions: [{ kind: 'addGoodsToStock', seat: 0, good: 'sword', amount: 5 }],
    });
  });

  it('asks the same price again after each payment of a tribute that opens again', () => {
    const { model } = openWithScript(rulesScript());
    const { script } = swapped(model, tributeReward(model, null, { ...SHOP, repeat: true }, NAMES, PEOPLE));
    const [opening, paid] = script.folders.at(-1)?.rules ?? [];
    // The paid rule opens the tribute anew and switches itself on, with no pause before the next reward.
    expect(paid?.repeat).toBeUndefined();
    expect(paid?.conditions).toEqual([{ kind: 'tributePaid', tribute: script.tributes.at(-1)?.id }]);
    expect(paid?.actions.slice(1)).toEqual(opening?.actions);
    expect(paid?.actions.at(-1)).toEqual({ kind: 'switchOnRule', rule: paid?.id });
  });

  it('refuses a price without goods, with more than a tribute asks or with a good twice', () => {
    const { model } = openWithScript(rulesScript());
    const many = Array.from({ length: MISSION_TRIBUTE_GOODS + 1 }, (_, n) => ({ good: `g${n}`, amount: 1 }));
    expect(() => tributeReward(model, null, { ...SHOP, price: [] }, NAMES, PEOPLE)).toThrow(RangeError);
    expect(() => tributeReward(model, null, { ...SHOP, price: many }, NAMES, PEOPLE)).toThrow(RangeError);
    expect(() =>
      tributeReward(
        model,
        null,
        {
          ...SHOP,
          price: [SHOP.price[0], SHOP.price[0]].flatMap((each) => (each === undefined ? [] : [each])),
        },
        NAMES,
        PEOPLE,
      ),
    ).toThrow(RangeError);
  });

  it('opens the tribute once the payer reached a place, and rewards with peace both ways', () => {
    const { model } = openWithScript(rulesScript());
    const values: TributeReward = {
      ...SHOP,
      trigger: { kind: 'reached', who: { seat: 0 }, area: { held: 'a1' } },
      reward: { kind: 'attitude', other: 1, stance: 'neutral' },
    };
    const [opening, paid] =
      swapped(model, tributeReward(model, null, values, NAMES, PEOPLE)).script.folders.at(-1)?.rules ?? [];
    expect(opening?.conditions).toEqual([{ kind: 'seatInArea', seat: 0, area: 'a1' }]);
    expect(paid?.actions).toEqual([
      { kind: 'setStance', from: 0, to: 1, stance: 'neutral' },
      { kind: 'setStance', from: 1, to: 0, stance: 'neutral' },
    ]);
  });
});
