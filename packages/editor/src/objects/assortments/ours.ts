import type { Seat } from '@open-northland/data';
import type { LandscapeKind } from '../landscape.js';
import { type Assortment, familiesOf, partOfDraws, type Weighed } from './assortment.js';
import { CLAY, GOLD, HERBS, IRON, QUARRY_SHARE, SEAM_CLUMPING, type Tuning } from './habitat.js';
import type {
  GroundName,
  HerdSowing,
  LandscapePart,
  LandscapeSowing,
  ShoalSowing,
  Sowing,
} from './sowing.js';

/**
 * The editor's own sets: what the pack's lists hold nothing like, the herds, the fishing ground, the
 * meadow's herbs to gather, a dense quarry and veins of full deposits, where the lists draw a deposit's
 * amount. Every number here is an editor design value; each says what it rests on, the shares as
 * `habitat.ts` measured them.
 */

/** Our sets' ids, in the catalogue's order. */
const OWN_IDS = ['herbs', 'quarry', 'iron', 'gold', 'clay', 'game', 'predators', 'fishing'] as const;
export type OwnId = (typeof OWN_IDS)[number];

/** Graphics numbered `from` to `to` of a family named `name` with the number in place of `#`. */
function numbered(name: string, from: number, to: number): string[] {
  const names: string[] = [];
  for (let number = from; number <= to; number++)
    names.push(name.replace('#', String(number).padStart(2, '0')));
  return names;
}

/** The rocks by the size the catalogue gives them by the ground their body takes: number 02, 03, 04 and
 *  07 medium, 01, 08 and 13 large; grey on mountain, khaki on desert and meadow, snowy on snow. */
const rocks = (numbers: readonly string[]): LandscapePart['kinds'] => ({
  mountain: numbers.map((number) => `stones ${number} grey`),
  desertStone: numbers.map((number) => `stones ${number} khaki`),
  desert: numbers.map((number) => `stones ${number} khaki`),
  meadow: numbers.map((number) => `stones ${number} khaki`),
  snow: numbers.map((number) => `stones ${number} Snow`),
});
const MEDIUM_ROCKS = ['02', '03', '04', '07'];
const LARGE_ROCKS = ['01', '08', '13'];

/** How often a part is drawn against the others of its set, as an author mixes them: the kind a set is
 *  named after leads, its companions fill in, rare kinds come seldom. */
const LEADS = 3;
const FILLS = 2;
const SELDOM = 1;

/** A herd of deer, stags or boars keeps to itself on maps the size of the pack's: two herds about 12 cells
 *  apart; a pack of wolves or bears roams wider, 16. A shoal, 5. */
const GAME_SPACING = 12;
const PREDATOR_SPACING = 16;
const SHOAL_SPACING = 5;
/** The content's largest group of deer, stags and boars is 6, of hares 4, of wolves 6, of bears 3; a
 *  sown herd stays under it so the game's animals can still gather young. */
const DEER_HERD = { least: 3, most: 5 } as const;
const HARE_HERD = { least: 2, most: 3 } as const;
const WOLF_PACK = { least: 3, most: 5 } as const;
const BEAR_HERD = { least: 1, most: 2 } as const;

/** The fishing ground: shoals apart on water. */
export const SHOALS: ShoalSowing = { sows: 'shoals', section: 'fish', spacing: SHOAL_SPACING };

const HERBS_SOWING: LandscapeSowing = {
  sows: 'landscape',
  section: 'plants',
  parts: [
    { weight: LEADS, kinds: { meadow: ['herb mine 01'], desertStone: ['herb mine 01'] }, word: 'herbs' },
    { weight: SELDOM, kinds: { meadow: ['herb 01'] }, word: 'bloom' },
    {
      weight: FILLS,
      word: 'flowers',
      kinds: {
        meadow: [
          ...numbered('grass flower #', 1, 8),
          ...numbered('grass flower_2 #', 1, 4),
          ...numbered('grass flower_3 #', 1, 4),
        ],
      },
    },
  ],
  ...HERBS,
};

/** A quarry stands as dense as the upper quarter of the pack's rocks, in seams. */
const QUARRY: LandscapeSowing = {
  sows: 'landscape',
  section: 'rocks',
  parts: [
    { weight: LEADS, kinds: rocks(MEDIUM_ROCKS), word: 'mediumRocks' },
    { weight: LEADS, kinds: rocks(LARGE_ROCKS), word: 'largeRocks' },
  ],
  share: QUARRY_SHARE,
  clumping: SEAM_CLUMPING,
  steepest: null,
};

/** A vein of the full deposits of `name` with the number in place of `#`, `count` graphics, on `ground`. */
const vein = (name: string, count: number, ground: GroundName, tuning: Tuning): LandscapeSowing => ({
  sows: 'landscape',
  section: 'deposits',
  parts: [{ weight: 1, kinds: { [ground]: numbered(name, 1, count) } }],
  ...tuning,
});
/** The content's iron and gold deposit graphics, 3 each, and clay's, 2. */
const IRON_GRAPHICS = 3;
const GOLD_GRAPHICS = 3;
const CLAY_GRAPHICS = 2;

const GAME: HerdSowing = {
  sows: 'herds',
  section: 'animals',
  parts: [
    { weight: LEADS, species: 'deer', herd: DEER_HERD },
    { weight: SELDOM, species: 'stags', herd: DEER_HERD },
    { weight: FILLS, species: 'boars', herd: DEER_HERD },
    { weight: FILLS, species: 'hares', herd: HARE_HERD },
  ],
  spacing: GAME_SPACING,
};

const PREDATORS: HerdSowing = {
  sows: 'herds',
  section: 'animals',
  parts: [
    { weight: LEADS, species: 'wolves', herd: WOLF_PACK },
    { weight: SELDOM, species: 'bears', herd: BEAR_HERD },
  ],
  spacing: PREDATOR_SPACING,
};

/** What each of our sets sows. */
export const OWN_SOWINGS: Readonly<Record<OwnId, Sowing>> = {
  herbs: HERBS_SOWING,
  quarry: QUARRY,
  iron: vein('iron mine #', IRON_GRAPHICS, 'mountain', IRON),
  gold: vein('gold mine #', GOLD_GRAPHICS, 'mountain', GOLD),
  clay: vein('clay mine #', CLAY_GRAPHICS, 'mud', CLAY),
  game: GAME,
  predators: PREDATORS,
  fishing: SHOALS,
};

/** Every graphic a landscape sowing's parts name, each with its part's draws shared out among them. */
function weighedOf(sowing: LandscapeSowing, kinds: ReadonlyMap<string, LandscapeKind>): Weighed[] {
  return sowing.parts.flatMap((part) => {
    const names = [...new Set(Object.values(part.kinds).flat())];
    return names.flatMap((name) => {
      const kind = kinds.get(name);
      return kind === undefined ? [] : [{ kind, weight: part.weight / names.length }];
    });
  });
}

/** Our sets, in the catalogue's order, each in the part of its section most of its draws fall in among
 *  `kinds`, the content's landscape kinds by name. */
export function ownAssortments(kinds: ReadonlyMap<string, LandscapeKind>): readonly Assortment[] {
  return OWN_IDS.map((id): Assortment => {
    const sowing = OWN_SOWINGS[id];
    const { section } = sowing;
    if (sowing.sows !== 'landscape') {
      const breadth = sowing.sows === 'herds' ? sowing.parts.length : 1;
      return { source: 'ours', id, section, part: null, sowing, breadth };
    }
    const names = new Set(sowing.parts.flatMap((part) => Object.values(part.kinds).flat()));
    return {
      source: 'ours',
      id,
      section,
      part: partOfDraws(weighedOf(sowing, kinds), section),
      sowing,
      breadth: familiesOf(names),
    };
  });
}

/** The sowing of herds of `species` alone, `size` animals each, as far apart as our set that sows the
 *  species keeps them, else as game; player `seat`'s, wild without one. */
export function herdSowing(species: string, size: number, seat?: Seat): HerdSowing {
  const kept = [GAME, PREDATORS].find((herds) => herds.parts.some((part) => part.species === species));
  return {
    sows: 'herds',
    section: 'animals',
    parts: [{ weight: 1, species, herd: { least: size, most: size } }],
    spacing: kept?.spacing ?? GAME_SPACING,
    ...(seat === undefined ? {} : { seat }),
  };
}
