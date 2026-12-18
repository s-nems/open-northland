import { GLYPH } from '@open-northland/ui/icons';
import { element } from '@open-northland/ui/parts/dom';
import type { RecipeId } from './view.js';

/** The glyphs of each recipe's picture: what the recipe is about, and what it brings about. */
const PICTURES: Readonly<Record<RecipeId, readonly [keyof typeof GLYPH, keyof typeof GLYPH]>> = {
  opening: ['scroll', 'star'],
  objective: ['star', 'chest'],
  victory: ['banner', 'star'],
  defeated: ['ban', 'next'],
  message: ['book', 'next'],
  defeat: ['skull', 'banner'],
  button: ['check', 'chest'],
  reinforcements: ['shield', 'wheel'],
  joins: ['addPerson', 'banner'],
  killed: ['swords', 'skull'],
  waves: ['swords', 'next'],
  tribute: ['scales', 'chest'],
  meeting: ['people', 'eye'],
  attitude: ['peace', 'swords'],
  village: ['house', 'banner'],
  weather: ['map', 'eye'],
  passage: ['gate', 'road'],
  subMap: ['map', 'go'],
  chest: ['chest', 'star'],
  lair: ['heart', 'replay'],
};

/** A recipe's picture, drawn by the editor rather than painted: a strip of land
 *  under a sky in the HUD's colours, the recipe's glyph large over it and a second one beside. */
export function recipePicture(recipe: RecipeId): HTMLElement {
  const [main, beside] = PICTURES[recipe];
  const picture = element('span', 'editor-recipe__picture');
  picture.setAttribute('aria-hidden', 'true');
  picture.dataset.recipe = recipe;
  picture.append(
    element('span', 'editor-recipe__glyph', GLYPH[main]),
    element('span', 'editor-recipe__beside', GLYPH[beside]),
  );
  return picture;
}
