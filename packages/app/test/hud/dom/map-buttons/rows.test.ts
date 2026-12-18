import type { ShownButton } from '@open-northland/sim';
import { TICKS_PER_SECOND } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { mapButtonRows, SHORTCUT_SLOTS, takesPress } from '../../../../src/hud/dom/map-buttons/rows.js';

const noGoods = (): undefined => undefined;
const shown = (button: number, over: Partial<ShownButton> = {}): ShownButton => ({
  button,
  stringId: button,
  hintStringId: null,
  icon: 'sword',
  pinned: false,
  locked: false,
  lockStringId: null,
  readyTick: 0,
  cost: [],
  payable: true,
  ...over,
});
const text = (id: number): string | undefined => (id === 99 ? undefined : `text ${id}`);

describe("the rows of a map's buttons", () => {
  it('gives the pinned buttons the shortcut slots in order, as many as there are keys', () => {
    const pinned = Array.from({ length: SHORTCUT_SLOTS + 1 }, (_, index) =>
      shown(index + 1, { pinned: true }),
    );
    const rows = mapButtonRows([shown(0), ...pinned], 0, text, noGoods);
    const slots = Array.from({ length: SHORTCUT_SLOTS }, (_, slot) => slot);
    expect(rows.map((row) => row.slot)).toEqual([null, ...slots, null]);
  });

  it('counts a wait down in whole game seconds and takes no press until it is over, nor while locked', () => {
    const waiting = shown(1, { readyTick: 3 * TICKS_PER_SECOND });
    const [early] = mapButtonRows([waiting], 1, text, noGoods);
    const [ready] = mapButtonRows([waiting], 3 * TICKS_PER_SECOND, text, noGoods);
    const [locked] = mapButtonRows([shown(2, { locked: true, lockStringId: 99 })], 0, text, noGoods);
    expect([early?.waitSeconds, ready?.waitSeconds]).toEqual([3, 0]);
    expect([early, ready, locked].map((row) => row !== undefined && takesPress(row))).toEqual([
      false,
      true,
      false,
    ]);
    // A reason the map's table lacks is no reason.
    expect(locked?.lockReason).toBeNull();
  });
});
