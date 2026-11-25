import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../../../../sim/test/fixtures/content.js';
import { contentChoices } from '../../../../../../src/entries/editor/stages/rules/addons/choices.js';
import type { ContentNames } from '../../../../../../src/entries/editor/stages/rules/content-names.js';

const NAMES: ContentNames = {
  content: (_kind, name) => name,
  building: (house) => house,
  stance: (stance) => stance,
  sound: () => undefined,
};
const slugs = (list: readonly { readonly slug: string }[]) => list.map((choice) => choice.slug);

describe('content choices of the add-on forms', () => {
  it('offers the playable tribes, the trades that fight, the ships and the carts, each by name', () => {
    const choices = contentChoices(testContent(), NAMES);
    expect(slugs(choices.tribes)).toEqual(['viking']);
    expect(slugs(choices.fighters)).toEqual(['hero_saber_hatschi', 'soldier_unarmed']);
    expect(slugs(choices.ships)).toEqual(['ship_small']);
    expect(slugs(choices.carts)).toEqual(['cart_no_ox', 'handcart', 'oxcart']);
  });
});
