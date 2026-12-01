import type { Clothing, ClothingLook } from '../../src/entries/editor/units/clothing.js';

/** Looks for a test: `looks` offered, none pictured, each named as its looks list names it. */
export function stubClothing(looks: readonly ClothingLook[] = []): Clothing {
  const lookOf = (worn: readonly string[]): ClothingLook | null =>
    looks.find((look) => look.recipes.join('\n') === worn.join('\n')) ?? null;
  return {
    looks,
    lookOf,
    nameOf: (worn) => (worn.length === 0 ? 'game' : (lookOf(worn)?.name ?? 'map')),
    figureOf: () => ({ job: 'civilian', tribe: 'viking', colour: undefined }),
    paint: () => false,
  };
}
