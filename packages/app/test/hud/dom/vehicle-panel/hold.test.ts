// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { createHoldSection } from '../../../../src/hud/dom/vehicle-panel/hold.js';
import { warmVehicleModel } from '../../../../src/hud/dom/vehicle-panel/warm-model.js';

afterEach(() => document.body.replaceChildren());

const WARM = warmVehicleModel(['water', 'mud', 'stone']);
const CART = 42;
const WATER = { goodType: 1, goodId: 'water', label: 'Water', current: 5, wanted: 0, reserved: 5 };
/** An own cart carrying water that nothing asks for yet. */
const WATER_CART = {
  ...WARM,
  entityId: CART,
  hold: {
    slots: 30,
    rows: [WATER],
    goods: [{ ...WATER, category: 0 }],
    routed: false,
    cargoHand: true,
    hauled: false,
  },
};

function mount(setWanted: () => boolean) {
  const unused = (): never => {
    throw new Error('unexpected vehicle action');
  };
  const section = createHoldSection({
    icons: (frame, id) => {
      frame.style.backgroundImage = `url("/${id}.png")`;
    },
    cue: unused,
    vehicle: {
      order: unused,
      setStance: unused,
      seatRider: unused,
      leave: unused,
      unloadPeople: unused,
      loadVehicle: unused,
      unloadVehicle: unused,
      setWanted,
      clearWanted: unused,
    },
  });
  document.body.append(section.element);
  return section;
}

it('replaces warm-up cargo icons when the first selected cart carries different goods', () => {
  const section = mount(() => true);
  section.update(WARM);
  section.update(WATER_CART);
  const row = section.element.querySelector('.on-cargo-row');
  expect(row?.querySelector('.on-cargo-row__name')?.textContent).toBe('Water');
  expect(row?.querySelector<HTMLElement>('.on-good__frame')?.style.backgroundImage).toBe('url("/water.png")');
});

it('counts a pressed load at once, and none of one the seat may not order', () => {
  const wantedAfterPress = (takes: boolean): string | null | undefined => {
    const { element, update } = mount(() => takes);
    update(WATER_CART);
    element.querySelector<HTMLButtonElement>('.on-counter__step:last-child')?.click();
    return element.querySelector('.on-counter__value')?.textContent;
  };
  expect(wantedAfterPress(true)).toBe('1');
  expect(wantedAfterPress(false)).toBe('0');
});
