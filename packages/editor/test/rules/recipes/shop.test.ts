import { MISSION_TRIBUTE_GOODS } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { type Shop, shop } from '../../../src/rules/recipes/shop.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Sklep', opening: 'Sklep otwarty', paid: 'Sklep', tribute: 'Sklep' };
const SHOP: Shop = {
  buyer: 0,
  seller: 1,
  text: 'Miecze za złoto',
  price: [
    { good: 'gold', amount: 30 },
    { good: 'wood', amount: 10 },
  ],
  reward: { kind: 'goods', good: 'sword', amount: 5 },
  repeat: false,
};

describe('„Sklep: trybut za nagrodę”', () => {
  it('opens the tribute with its whole price at the start, and rewards the payment once', () => {
    const { model } = openWithScript(rulesScript());
    const { script, strings } = swapped(model, shop(model, null, SHOP, NAMES));
    const tribute = script.tributes.at(-1);
    expect(tribute).toMatchObject({ label: 'Sklep', slot: 1 });
    const [opening, paid] = script.folders.at(-1)?.rules ?? [];
    const text = opening?.actions[0]?.op === 'CreateTribute' ? opening.actions[0].text : null;
    expect(strings.texts[text ?? 't0']).toEqual({ pol: 'Miecze za złoto' });
    expect(opening).toMatchObject({
      label: 'Sklep otwarty',
      active: true,
      conditions: [],
      actions: [
        { op: 'CreateTribute', tribute: tribute?.id, player: 0, otherPlayer: 1, text },
        { op: 'AddTributeGoods', tribute: tribute?.id, good: 'gold', amount: 30 },
        { op: 'AddTributeGoods', tribute: tribute?.id, good: 'wood', amount: 10 },
        { op: 'ActivateMission', rule: paid?.id },
      ],
    });
    expect(paid).toEqual({
      id: paid?.id,
      label: 'Sklep',
      active: false,
      visible: false,
      require: 'all',
      conditions: [{ op: 'PayTribute', tribute: tribute?.id }],
      actions: [{ op: 'AddGoodsToAnyStock', player: 0, good: 'sword', amount: 5 }],
    });
  });

  it('asks the same price again after each payment of a shop that opens again', () => {
    const { model } = openWithScript(rulesScript());
    const { script } = swapped(model, shop(model, null, { ...SHOP, repeat: true }, NAMES));
    const [opening, paid] = script.folders.at(-1)?.rules ?? [];
    expect(paid?.repeat).toBe(true);
    expect(paid?.actions.slice(1)).toEqual(opening?.actions.slice(0, -1));
    // The editor paces a repeating rule without a time with its pause.
    expect(paid?.conditions.at(-1)).toMatchObject({ op: 'TimeGone' });
  });

  it('refuses a price without goods, with more than a tribute asks or with a good twice', () => {
    const { model } = openWithScript(rulesScript());
    const many = Array.from({ length: MISSION_TRIBUTE_GOODS + 1 }, (_, n) => ({ good: `g${n}`, amount: 1 }));
    expect(() => shop(model, null, { ...SHOP, price: [] }, NAMES)).toThrow(RangeError);
    expect(() => shop(model, null, { ...SHOP, price: many }, NAMES)).toThrow(RangeError);
    expect(() =>
      shop(
        model,
        null,
        {
          ...SHOP,
          price: [SHOP.price[0], SHOP.price[0]].flatMap((each) => (each === undefined ? [] : [each])),
        },
        NAMES,
      ),
    ).toThrow(RangeError);
  });
});
