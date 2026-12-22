import { describe, expect, it } from 'vitest';
import type { TradePanelModel } from '../../../../src/hud/details-panel/model/index.js';
import { bodyOf } from '../../../../src/hud/dom/settler-panel/trade.js';
import { settlementToggle } from '../../../../src/hud/dom/settler-panel/trade-stops.js';
import { ownRoute } from '../../../support/trade-route.js';

describe('the settler panel’s Handel summary', () => {
  it('offers the trade window only for two own stops, the agreement for a foreign one', () => {
    expect(bodyOf(ownRoute())).toEqual({ own: true, agreement: false });
    const foreign: TradePanelModel = { ...ownRoute(), stock: null, foreign: true };
    expect(bodyOf(foreign)).toEqual({ own: false, agreement: true });
    const one: TradePanelModel = {
      ...ownRoute(),
      stops: ownRoute().stops.slice(0, 1),
      stock: null,
      attachSlot: 1,
    };
    expect(bodyOf(one)).toEqual({ own: false, agreement: false });
  });

  it('offers "osada" on an own storehouse stop, refused while the other stop stands for a shared settlement', () => {
    const [storehouse, barracks] = ownRoute().stops;
    if (storehouse === undefined || barracks === undefined) throw new Error('route has two stops');
    expect(settlementToggle(storehouse)).toEqual({ shown: true, enabled: true, pressed: 'false' });
    expect(settlementToggle(barracks).shown).toBe(false);
    expect(settlementToggle({ ...storehouse, sharesSettlement: true })).toMatchObject({ enabled: false });
    expect(settlementToggle({ ...storehouse, settlement: true, sharesSettlement: true })).toMatchObject({
      enabled: true,
      pressed: 'true',
    });
  });
});
