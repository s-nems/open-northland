import type { RecipeEdit } from '@open-northland/editor/rules';
import type { PlaceMark } from '../../../marks/layer.js';

/** The recipes of RULES.md section 5 the stage offers, in that section's order. */
export const RECIPES = [
  'opening',
  'defeat',
  'waves',
  'objective',
  'shop',
  'reach',
  'reveal',
  'attitude',
  'village',
  'unlock',
  'passage',
  'reinforcements',
] as const;
export type RecipeId = (typeof RECIPES)[number];

/** One recipe's form over its draft, which the form keeps for the editor session. */
export interface RecipeView {
  /** Whether its rules name players, so it waits for a map with two seats. */
  readonly players: boolean;
  /** The form's fields. */
  readonly element: HTMLElement;
  /** Show the draft's values again, the map's things as they stand now. */
  show(): void;
  /** Put the keyboard on the first field. */
  focus(): void;
  /** The parts of the rules the author has not set yet, each in a few words. */
  missing(): readonly string[];
  /** The recipe written over the map's documents as they stand. */
  write(): RecipeEdit;
  /** The places the draft names, as the map draws them while the form shows. */
  places(): readonly PlaceMark[];
  /** Forget the draft, as after its rules were written. */
  reset(): void;
}
