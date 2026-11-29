import { type ContentSet, PLAYER_COLOR_NAMES } from '@open-northland/data';
import type { ScriptDocument, Unit } from '@open-northland/data/map-format';
import type { ContentIr } from '../../../content/ir/rows.js';
import { createUnitPictures, type UnitPictures } from '../../../hud/dom/knowledge/art.js';
import { button, element, setChildren, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../shell/control-key.js';
import { type GridLines, rovingGrid } from '../shell/grid.js';
import { seatChipOf } from '../shell/seat-ink.js';
import type { PlayerChoices } from '../stages/players/choices.js';
import './clothing.css';

type ColourName = (typeof PLAYER_COLOR_NAMES)[number];

/** The original's ten player colours, whose team recipes a map of the original names. */
const ORIGINAL_TEAM_COLOURS = 10;
/** The looks shipped maps give a people group alone that are neither a team colour nor a character's
 *  own look, in the order offered. An editor design list. */
const OTHER_LOOKS = [
  'ghost',
  'frank_woman_special',
  'vik_woman_pow',
  'grizzuold',
  'human_armor_000',
  'sar_man_base',
  'egy_man_base',
  'byz_woman_base',
] as const;
/** Who stands for a group without a placed member: a grown viking man. An editor design value. */
const STAND_IN = { tribe: 'viking', job: 'civilist' } as const;

/** The families the offered looks are listed under, in order. */
export const CLOTHING_FAMILIES = ['team', 'characters', 'other'] as const;
export type ClothingFamily = (typeof CLOTHING_FAMILIES)[number];

/** A look a people group may wear: the palette recipes it lays, in order, and its name: a team look's
 *  colour, a character's name, or another look's number. */
export interface ClothingLook {
  readonly family: ClothingFamily;
  readonly recipes: readonly string[];
  readonly name: string;
  /** A team look's colour, which its chip shows as a swatch beside the picture. */
  readonly colour?: ColourName | undefined;
}

/** Who a look is shown on: a person of trade `job` of people `tribe`, in the colour of his owner. */
export interface ClothingFigure {
  readonly job: string;
  readonly tribe: string;
  readonly colour: ColourName | undefined;
}

/** The looks a people group may wear and how they are pictured. */
export interface Clothing {
  readonly looks: readonly ClothingLook[];
  /** The offered look that lays exactly `recipes`; null for the game's own look or the map's own mix. */
  lookOf(recipes: readonly string[]): ClothingLook | null;
  /** Its words: the game's own look, an offered look's, or the map's own mix. */
  nameOf(recipes: readonly string[]): string;
  /** The figure a group's looks are shown on: its first placed person, else a grown viking man. */
  figureOf(members: readonly Unit[], script: ScriptDocument): ClothingFigure;
  /** Paint `figure` dressed in `recipes`, the game's own look with none, `boxPx` square; false where the
   *  content draws no such person. */
  paint(image: HTMLImageElement, figure: ClothingFigure, recipes: readonly string[], boxPx: number): boolean;
}

/**
 * The looks of `content` a people group may wear: the original's ten team colours by the colour's name,
 * each hero's and monster's own look by its name, and the other looks shipped maps give a group, by
 * number. A recipe the content lacks is not offered.
 */
export function createClothing(
  ir: ContentIr,
  content: ContentSet,
  choices: PlayerChoices,
  words: EditorMessages['objects']['clothing'],
): Clothing {
  const recipes = new Set(content.humanPalettes.recipes.map((recipe) => recipe.name));
  const colourNames: readonly string[] = messages().animation.playerColors;
  const team = content.humanPalettes.players
    .filter((row) => row.player < ORIGINAL_TEAM_COLOURS && recipes.has(row.male))
    .sort((a, b) => a.player - b.player)
    .map((row) => ({
      family: 'team' as const,
      recipes: [row.male],
      name: colourNames[row.player] ?? PLAYER_COLOR_NAMES[row.player] ?? String(row.player),
      colour: PLAYER_COLOR_NAMES[row.player],
    }));
  const tribeSlugs = new Map(content.tribes.map((row) => [row.typeId, row.id]));
  const jobSlugs = new Map(content.jobs.map((row) => [row.typeId, row.id]));
  /** The name of a hero or a monster of people `tribe` in trade `job`; undefined for anyone else. */
  const characterName = (tribe: string, job: string): string | undefined =>
    choices.heroesOf(tribe).find((hero) => hero.slug === job)?.name ??
    choices.monsters.find((monster) => monster.tribe === tribe && monster.job === job)?.name;
  const characters = new Map<string, ClothingLook>();
  for (const look of content.jobGraphics) {
    const [recipe, ...more] = look.randomPalettes;
    if (recipe === undefined || more.length > 0 || !recipes.has(recipe) || characters.has(recipe)) continue;
    const name = characterName(tribeSlugs.get(look.tribe) ?? '', jobSlugs.get(look.job) ?? '');
    if (name !== undefined) characters.set(recipe, { family: 'characters', recipes: [recipe], name });
  }
  const others = OTHER_LOOKS.filter((recipe) => recipes.has(recipe) && !characters.has(recipe)).map(
    (recipe, at) => ({
      family: 'other' as const,
      recipes: [recipe],
      name: formatMessage(words.other, { number: at + 1 }),
    }),
  );
  const looks: readonly ClothingLook[] = [...team, ...characters.values(), ...others];
  const bySingle = new Map(looks.map((look) => [look.recipes.join('\n'), look]));
  let pictures: UnitPictures | null = null;
  const tribeTypes = new Map(content.tribes.map((row) => [row.id, row.typeId]));
  const jobTypes = new Map(content.jobs.map((row) => [row.id, row.typeId]));
  const lookOf = (worn: readonly string[]): ClothingLook | null =>
    worn.length === 0 ? null : (bySingle.get(worn.join('\n')) ?? null);
  return {
    looks,
    lookOf,
    nameOf(worn) {
      if (worn.length === 0) return words.game;
      return lookOf(worn)?.name ?? words.map;
    },
    figureOf(members, script) {
      const person = members.find((unit) => unit.kind === 'person');
      if (person === undefined) return { ...STAND_IN, colour: undefined };
      const colour =
        person.seat === 'wild' ? undefined : script.seats.find((row) => row.seat === person.seat)?.colour;
      return { job: person.job, tribe: person.tribe, colour };
    },
    paint(image, figure, worn, boxPx) {
      const job = jobTypes.get(figure.job);
      const tribe = tribeTypes.get(figure.tribe);
      if (job === undefined || tribe === undefined) return false;
      pictures ??= createUnitPictures(ir);
      const player = figure.colour === undefined ? undefined : PLAYER_COLOR_NAMES.indexOf(figure.colour);
      return pictures.person(image, job, tribe, boxPx, { player, recipes: worn });
    },
  };
}

/** The side of a look's picture on its chip, in design px. An editor design value. */
const CHIP_ART_PX = 40;

/** One chip of the looks: what it lays and its words, written beside its picture where `named`. */
interface Chip {
  readonly recipes: readonly string[];
  readonly label: string;
  readonly tip: string;
  readonly named?: boolean;
  readonly colour?: ColourName | undefined;
}

/** The chips of the looks, one radio group the arrows walk. */
export interface ClothingChips {
  readonly element: HTMLElement;
  /** Show the looks on `figure`, `worn` pressed; a mix no chip offers shows as a chip of its own. */
  show(figure: ClothingFigure, worn: readonly string[]): void;
}

/**
 * The looks as chips of pictures under their families' captions: „Jak wybierze gra” first, then the team
 * colours, the characters and the other looks, each a picture of `figure` dressed in it with its name in
 * the tooltip, and a chip „Strój z mapy” for a mix of the map's own while it wears one. A pick calls
 * `pick` with the recipes; the controls take the keys `key.<index>`.
 */
export function createClothingChips(
  clothing: Clothing,
  words: EditorMessages['objects']['clothing'],
  key: string,
  pick: (recipes: readonly string[]) => void,
): ClothingChips {
  const root = element('div', 'editor-clothing');
  root.setAttribute('role', 'radiogroup');
  root.setAttribute('aria-label', words.title);
  let lines: HTMLButtonElement[][] = [];
  const roving = rovingGrid(root, (): GridLines => lines);
  const chipOf = (chip: Chip, figure: ClothingFigure, worn: readonly string[], at: number) => {
    const control = button('on-button editor-clothing__chip');
    control.setAttribute('role', 'radio');
    control.setAttribute('aria-label', chip.label);
    control.setAttribute(KEY_ATTRIBUTE, `${key}.${at}`);
    const checked = chip.recipes.length === worn.length && chip.recipes.every((name, i) => name === worn[i]);
    control.setAttribute('aria-checked', String(checked));
    setTip(control, chip.tip);
    const image = element('img', '');
    image.alt = '';
    const drawn = clothing.paint(image, figure, chip.recipes, CHIP_ART_PX);
    if (drawn) control.append(image);
    if (chip.colour !== undefined) {
      const swatch = element('span', 'editor-clothing__swatch');
      swatch.style.background = seatChipOf(chip.colour).fill;
      control.append(swatch);
    }
    if (!drawn || chip.named === true) {
      const label = element('span', '');
      write(label, chip.label);
      control.append(label);
      control.classList.add('editor-clothing__chip--named');
    }
    control.addEventListener('click', () => pick(chip.recipes));
    return control;
  };
  return {
    element: root,
    show(figure, worn) {
      const families: { readonly caption: string; readonly chips: readonly Chip[] }[] = [
        {
          caption: words.gameFamily,
          chips: [
            { recipes: [], label: words.game, tip: words.gameTip, named: true },
            ...(worn.length > 0 && clothing.lookOf(worn) === null
              ? [{ recipes: worn, label: words.map, tip: words.mapTip, named: true }]
              : []),
          ],
        },
        ...CLOTHING_FAMILIES.map((family) => ({
          caption: words.families[family],
          chips: clothing.looks
            .filter((look) => look.family === family)
            .map((look) => ({
              recipes: look.recipes,
              label: look.name,
              tip: formatMessage(words.tips[family], { name: look.name }),
              colour: look.colour,
            })),
        })),
      ];
      let at = 0;
      lines = [];
      const blocks = families
        .filter((family) => family.chips.length > 0)
        .map((family) => {
          const caption = element('p', 'editor-clothing__caption');
          write(caption, family.caption);
          const row = element('div', 'editor-clothing__chips');
          const controls = family.chips.map((chip) => chipOf(chip, figure, worn, at++));
          lines.push(controls);
          row.append(...controls);
          return [caption, row];
        });
      setChildren(root, blocks.flat());
      roving.rest();
    },
  };
}

/** A look as one picture: `figure` dressed in `worn`, its name beside it. */
export function clothingPicture(
  clothing: Clothing,
  figure: ClothingFigure,
  worn: readonly string[],
): HTMLElement {
  const line = element('span', 'editor-clothing__worn');
  const image = element('img', '');
  image.alt = '';
  if (clothing.paint(image, figure, worn, CHIP_ART_PX)) line.append(image);
  const name = element('span', '');
  write(name, clothing.nameOf(worn));
  line.append(name);
  return line;
}
