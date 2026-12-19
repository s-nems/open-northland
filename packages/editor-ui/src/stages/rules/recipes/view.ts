import type { RecipeEdit } from '@open-northland/editor/rules';
import type { PlaceMark, RouteMark } from '../../../marks/layer.js';

/** The recipes the stage offers under each heading, the headings and the recipes in each by how many
 *  maps of the corpus write their rules. */
export const RECIPE_GROUPS = {
  story: ['opening', 'objective', 'victory', 'defeated', 'message', 'defeat', 'button'],
  army: ['reinforcements', 'joins', 'killed', 'waves'],
  diplomacy: ['tribute', 'meeting', 'attitude', 'village'],
  map: ['weather', 'passage', 'subMap', 'chest', 'lair'],
} as const;
export type RecipeGroup = keyof typeof RECIPE_GROUPS;
export type RecipeId = (typeof RECIPE_GROUPS)[RecipeGroup][number];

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
  places(): readonly (PlaceMark | RouteMark)[];
  /** Forget the draft, as after its rules were written. */
  reset(): void;
}
