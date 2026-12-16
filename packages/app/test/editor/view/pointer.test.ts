import type { Pickable } from '@open-northland/world-view/picking';
import { describe, expect, it } from 'vitest';
import { rankedUnitAt } from '../../../src/editor/view/pointer.js';

const HOUSE = 1;
const PERSON = 2;
/** A house whose picture box spans a wide square round its feet. */
const BOX = { minX: -100, maxX: 100, minY: -150, maxY: 20 };
/** The house's feet stand lower on the screen than a person standing behind it. */
const HOUSE_FEET_Y = 10;
const PERSON_AT = { x: 80, y: -20 };

const house = (solid: boolean): Pickable => ({
  ref: HOUSE,
  x: 0,
  y: HOUSE_FEET_Y,
  kind: 'building',
  box: BOX,
  pixelHit: () => solid,
});
const person: Pickable = { ref: PERSON, ...PERSON_AT, kind: 'settler' };

describe('the unit a click on the editor map takes', () => {
  it('is a person standing behind a house the click also lands on, as in the game', () => {
    expect(rankedUnitAt([house(true), person], PERSON_AT.x, PERSON_AT.y - 1)?.ref).toBe(PERSON);
  });

  it('is no house where the click lands in its box but off its picture', () => {
    expect(rankedUnitAt([house(false)], BOX.maxX - 1, BOX.minY + 1)).toBeNull();
  });

  it('of a pick of houses alone is the house a person behind it overlaps', () => {
    expect(rankedUnitAt([house(true), person], PERSON_AT.x, PERSON_AT.y - 1, 'building')?.ref).toBe(HOUSE);
  });

  it('is the house on a solid texel of its picture', () => {
    expect(rankedUnitAt([house(true)], 0, 0)?.ref).toBe(HOUSE);
  });
});
