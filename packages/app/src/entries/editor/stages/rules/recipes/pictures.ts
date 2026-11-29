import { GLYPH } from '../../../../../hud/dom/icons.js';
import { element } from '../../../../../hud/dom/parts/dom.js';
import type { RecipeId } from './view.js';

/** The glyphs of each recipe's picture: what the recipe is about, and what it brings about. */
const PICTURES: Readonly<Record<RecipeId, readonly [keyof typeof GLYPH, keyof typeof GLYPH]>> = {
  opening: ['scroll', 'star'],
  objective: ['star', 'chest'],
  defeat: ['skull', 'banner'],
  reinforcements: ['shield', 'wheel'],
  waves: ['swords', 'next'],
  tribute: ['scales', 'chest'],
  attitude: ['peace', 'swords'],
  village: ['house', 'banner'],
  passage: ['gate', 'road'],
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
