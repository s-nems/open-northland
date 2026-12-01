import {
  emptyHumanPalettes,
  type GoodPaletteRecipe,
  type HumanPalettes,
  type JobGraphics,
  type PlayerPaletteRecipes,
  type RandomPaletteRecipe,
} from '@open-northland/data';
import { assertPaletteBytes } from '@open-northland/formats/image';
import {
  extractPaletteIndex,
  iniBytesToSections,
  paletteAliasMap,
  type RuleSection,
  rampAliasMap,
} from '@open-northland/formats/ini';
import { decodePcx } from '@open-northland/formats/pcx';
import {
  PLAYER_COLORS,
  type PlayerColorDef,
  type PlayerTone,
  toneRamp,
} from '@open-northland/formats/player-palette';
import { cutRamp, extractRandomPalettes } from '@open-northland/formats/random-palette';
import { resolveSourceFile, type SourceRoots } from '../../roots.js';
import { readCorrectedSourceFile, readShippedSourceFile } from '../source-files.js';
import type { JobChangeRecipes } from './job-graphics.js';

const RANDOMPALETTE_INI = 'Data/engine2d/inis/humans/randompalette.ini';
const PALETTES_INI = 'Data/engine2d/inis/palettes/palettes.ini';

/** `TArmorType` tiers: none, wool, leather, chain, plate. */
const ARMOR_TIERS = 5;
/** Original behavior: a soldier's armor recipe is `human_armor_%3.3d` of its armor type. */
const armorRecipeName = (tier: number): string => `human_armor_${String(tier).padStart(3, '0')}`;
/** Original behavior: player colour `n` gives males `player_%2.2d` and females `woman_%2.2d`. */
const maleRecipeName = (color: number): string => `player_${String(color).padStart(2, '0')}`;
const femaleRecipeName = (color: number): string => `woman_${String(color).padStart(2, '0')}`;
/** The recipes a crewed handcart and ox cart apply to their driver. */
const CART_RECIPES = { handcart: 'good_handcart', oxcart: 'good_oxcart' } as const;
/** The prefix of the `randompalette.ini` recipes named after a good. */
const GOOD_RECIPE_PREFIX = 'good_';
/** The `good_*` recipes whose name matches no good's by the rules of {@link goodPaletteRecipes}. */
const GOOD_RECIPE_ALIASES: Readonly<Record<string, string>> = {
  good_clay: 'mud',
  good_tools_iron: 'tool_iron',
  good_tools_wooden: 'tool_wooden',
};
/**
 * Goods no recipe is named after, painted with another good's. Project choice: coin, which the original
 * draws as an unpainted brown stack, wears the gold recipe so the coins it is minted into read as gold.
 */
const BORROWED_GOOD_RECIPES: Readonly<Record<string, string>> = {
  coin: 'good_gold',
};
/**
 * Good recipes drawn in another ramp. Project choice: `good_gold` paints the gold load in `colors yellow`,
 * whose dark shades, the ones the load is mostly drawn in, read as a brown roof tile.
 */
const GOOD_RECIPE_RAMPS: Readonly<Record<string, string>> = {
  good_gold: 'player 02a',
};

/** The shipped colour whose recipes the synthetic player colours mirror. */
const SYNTHETIC_TEMPLATE_COLOR = 0;

/** Everything {@link buildHumanPalettes} reads, already parsed; `loadPalette` reads a `gfxfile` `.pcx`
 *  trailer and throws when it cannot. */
export interface HumanPaletteSources {
  /** Every `[RandomPalette]` recipe, in file order. */
  readonly recipes: readonly RandomPaletteRecipe[];
  /** The `palettes.ini` sections naming the `[GfxPalette256]` files and `[GfxPalette16]` ramps. */
  readonly paletteSections: readonly RuleSection[];
  readonly jobGraphics: readonly JobGraphics[];
  readonly jobChanges: readonly JobChangeRecipes[];
  /** The goods a `good_*` recipe can name, by `id`. */
  readonly goods: readonly { readonly typeId: number; readonly id: string }[];
  readonly loadPalette: (gfxFile: string) => Promise<Uint8Array>;
}

const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

const squash = (name: string): string => name.replaceAll('_', '');

/**
 * The good each `good_<X>` recipe colours a carrier of: the good whose id equals X ignoring case and
 * underscores, else every good whose id starts with `X_`, else the named alias; a good none of them
 * matches may borrow another good's recipe. The cart recipes stay out, since the driving figure applies
 * them. A good matched by two recipes keeps the first in file order.
 */
export function goodPaletteRecipes(
  recipes: readonly RandomPaletteRecipe[],
  goods: readonly { readonly typeId: number; readonly id: string }[],
): GoodPaletteRecipe[] {
  const carts = new Set<string>(Object.values(CART_RECIPES));
  const out: GoodPaletteRecipe[] = [];
  const claimed = new Set<number>();
  for (const { name } of recipes) {
    if (!name.startsWith(GOOD_RECIPE_PREFIX) || carts.has(name)) continue;
    const stem = name.slice(GOOD_RECIPE_PREFIX.length);
    const alias = GOOD_RECIPE_ALIASES[name];
    const exact = goods.filter((g) => squash(g.id.toLowerCase()) === squash(stem));
    const matched =
      alias !== undefined
        ? goods.filter((g) => g.id === alias)
        : exact.length > 0
          ? exact
          : goods.filter((g) => g.id.toLowerCase().startsWith(`${stem}_`));
    for (const good of matched) {
      if (claimed.has(good.typeId)) continue;
      claimed.add(good.typeId);
      out.push({ good: good.typeId, recipe: name });
    }
  }
  const names = new Set(recipes.map((r) => r.name));
  for (const good of goods) {
    const recipe = BORROWED_GOOD_RECIPES[good.id];
    if (recipe === undefined || claimed.has(good.typeId) || !names.has(recipe)) continue;
    claimed.add(good.typeId);
    out.push({ good: good.typeId, recipe });
  }
  return out;
}

/** A synthetic colour's copy of a template recipe, every ramp swapped for its toned twin. */
function synthesizeRecipe(template: RandomPaletteRecipe, name: string, color: string): RandomPaletteRecipe {
  return {
    name,
    patches: template.patches.map((patch) =>
      patch.source.kind === 'ramp'
        ? { ...patch, source: { kind: 'ramp', ramp: syntheticRampName(patch.source.ramp, color) } }
        : patch,
    ),
  };
}

/** A copy of `recipe` with every ramp line painting `ramp`. */
function recolourRecipe(recipe: RandomPaletteRecipe, name: string, ramp: string): RandomPaletteRecipe {
  return {
    name,
    patches: recipe.patches.map((patch) =>
      patch.source.kind === 'ramp' ? { ...patch, source: { kind: 'ramp', ramp } } : patch,
    ),
  };
}

const syntheticRampName = (ramp: string, color: string): string => `${ramp} as ${color}`;

/**
 * Composes the `humanPalettes` lane: every recipe, the job change, player colour, armor tier, cart and
 * good recipes, the ramps the recipes name resolved to their 16 colours, and the base palettes the looks
 * name. Throws on a player, armor or cart recipe, a ramp or a base palette that does not resolve.
 *
 * Player colours from 10 on have no original. Approximation: their recipes copy colour 0's with every
 * ramp toned to the colour's {@link PLAYER_COLORS} tone.
 */
export async function buildHumanPalettes(sources: HumanPaletteSources): Promise<HumanPalettes> {
  const recipeByName = new Map(sources.recipes.map((r) => [r.name, r]));
  const reach = (name: string, by: string): string => {
    if (!recipeByName.has(name)) throw new Error(`human palettes: ${by} names unknown recipe "${name}"`);
    return name;
  };
  const recipeOf = (name: string, by: string): RandomPaletteRecipe => {
    const recipe = recipeByName.get(reach(name, by));
    if (recipe === undefined) throw new Error(`human palettes: recipe "${name}" vanished`);
    return recipe;
  };

  // Original behavior: a job change record whose last name is absent or unknown applies no recipe. That
  // record is kept without one: it still stops the runtime's walk up to the parent job's record.
  const jobChanges = sources.jobChanges.map(({ tribe, job, recipes }) => {
    const last = recipes.at(-1);
    return last === undefined || !recipeByName.has(last)
      ? { tribe, job }
      : { tribe, job, recipe: reach(last, 'job change') };
  });
  const recoloured = new Map<string, RandomPaletteRecipe>();
  const goodRecipes = goodPaletteRecipes(sources.recipes, sources.goods).map((g) => {
    const ramp = GOOD_RECIPE_RAMPS[g.recipe];
    if (ramp === undefined) return { ...g, recipe: reach(g.recipe, 'good') };
    const name = `${g.recipe} in ${ramp}`;
    if (!recoloured.has(name)) recoloured.set(name, recolourRecipe(recipeOf(g.recipe, 'good'), name, ramp));
    return { ...g, recipe: name };
  });
  const armorRecipes = Array.from({ length: ARMOR_TIERS }, (_, tier) =>
    reach(armorRecipeName(tier), 'armor tier'),
  );
  const cartRecipes = {
    handcart: reach(CART_RECIPES.handcart, 'handcart'),
    oxcart: reach(CART_RECIPES.oxcart, 'ox cart'),
  };

  const synthetic: {
    recipe: RandomPaletteRecipe;
    template: RandomPaletteRecipe;
    color: string;
    tone: PlayerTone;
  }[] = [];
  const playerRecipes = (color: PlayerColorDef): PlayerPaletteRecipes => {
    if (color.source.kind === 'pcx') {
      return {
        player: color.id,
        male: reach(maleRecipeName(color.id), `player colour ${color.id}`),
        female: reach(femaleRecipeName(color.id), `player colour ${color.id}`),
      };
    }
    const tone = color.source;
    const pad = String(color.id).padStart(2, '0');
    const pair = [
      [recipeOf(maleRecipeName(SYNTHETIC_TEMPLATE_COLOR), 'synthetic player'), `synthetic_player_${pad}`],
      [recipeOf(femaleRecipeName(SYNTHETIC_TEMPLATE_COLOR), 'synthetic player'), `synthetic_woman_${pad}`],
    ] as const;
    for (const [template, name] of pair) {
      synthetic.push({
        recipe: synthesizeRecipe(template, name, color.name),
        template,
        color: color.name,
        tone,
      });
    }
    return { player: color.id, male: pair[0][1], female: pair[1][1] };
  };
  const players = PLAYER_COLORS.map(playerRecipes);

  // Every recipe is kept: a map's `[misc_humangraphics]` row may name any of them.
  const recipes = [...sources.recipes, ...recoloured.values()];
  const resolver = paletteResolver(sources);
  const ramps = new Map<string, string>();
  for (const recipe of recipes) {
    for (const patch of recipe.patches) {
      if (patch.source.kind !== 'ramp' || ramps.has(patch.source.ramp)) continue;
      ramps.set(patch.source.ramp, toHex(await resolver.ramp(patch.source.ramp, recipe.name)));
    }
  }
  for (const { template, color, tone } of synthetic) {
    for (const patch of template.patches) {
      if (patch.source.kind !== 'ramp') continue;
      const ramp = await resolver.ramp(patch.source.ramp, template.name);
      ramps.set(syntheticRampName(patch.source.ramp, color), toHex(toneRamp(ramp, tone)));
    }
  }

  const baseNames = new Set<string>();
  for (const look of sources.jobGraphics) {
    if (look.bodyPalette !== undefined) baseNames.add(look.bodyPalette);
    if (look.headPalette !== undefined) baseNames.add(look.headPalette);
  }
  const bases: Record<string, string> = {};
  for (const name of [...baseNames].sort()) bases[name] = toHex(await resolver.base(name));

  return {
    bases,
    ramps: Object.fromEntries([...ramps].sort(([a], [b]) => (a < b ? -1 : 1))),
    recipes: [...recipes, ...synthetic.map((s) => s.recipe)],
    players,
    armorRecipes,
    cartRecipes,
    jobChanges,
    goodRecipes,
  };
}

/** Resolves `[GfxPalette256]` and `[GfxPalette16]` names to colours, reading each `.pcx` once. */
function paletteResolver(sources: HumanPaletteSources): {
  base: (name: string) => Promise<Uint8Array>;
  ramp: (name: string, recipe: string) => Promise<Uint8Array>;
} {
  const files = paletteAliasMap(extractPaletteIndex(sources.paletteSections));
  const rampAliases = rampAliasMap(sources.paletteSections);
  const loaded = new Map<string, Promise<Uint8Array>>();
  const base = (name: string): Promise<Uint8Array> => {
    const file = files.get(name);
    if (file === undefined) throw new Error(`human palettes: no [GfxPalette256] named "${name}"`);
    let palette = loaded.get(file);
    if (palette === undefined) {
      palette = sources.loadPalette(file);
      loaded.set(file, palette);
    }
    return palette;
  };
  const ramp = async (name: string, recipe: string): Promise<Uint8Array> => {
    const alias = rampAliases.get(name);
    if (alias === undefined)
      throw new Error(`human palettes: recipe "${recipe}" names unknown ramp "${name}"`);
    const colours = cutRamp(await base(alias.source), alias.range);
    if (colours === undefined) throw new Error(`human palettes: ramp "${name}" overruns its palette`);
    return colours;
  };
  return { base, ramp };
}

/**
 * The `humanPalettes` lane from the mod tree. A tree without `randompalette.ini` yields the empty lane,
 * the way an absent source contributes nothing elsewhere; a present one must resolve completely.
 */
export async function loadHumanPalettes(
  roots: SourceRoots,
  jobGraphics: readonly JobGraphics[],
  jobChanges: readonly JobChangeRecipes[],
  goods: HumanPaletteSources['goods'],
): Promise<HumanPalettes> {
  if ((await resolveSourceFile(roots, RANDOMPALETTE_INI)) === undefined) return emptyHumanPalettes;
  return buildHumanPalettes({
    recipes: extractRandomPalettes(
      iniBytesToSections(await readCorrectedSourceFile(roots, RANDOMPALETTE_INI)),
    ),
    paletteSections: iniBytesToSections(await readShippedSourceFile(roots, PALETTES_INI)),
    jobGraphics,
    jobChanges,
    goods,
    loadPalette: async (gfxFile) => {
      const palette = decodePcx(await readShippedSourceFile(roots, gfxFile)).palette;
      if (palette === undefined) throw new Error(`human palettes: ${gfxFile} has no palette trailer`);
      assertPaletteBytes(palette, 'human palettes', gfxFile);
      return palette;
    },
  });
}
