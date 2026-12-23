import type { ContentIr } from '@open-northland/content/ir/rows';
import { type ContentSet, PLAYER_COLOR_NAMES } from '@open-northland/data';
import { isFigure } from '@open-northland/editor/objects';
import { formatMessage, messages } from '@open-northland/i18n';
import type { ScriptDocument, Unit } from '@open-northland/map-format';
import { button, element, setChildren, setTip, write } from '@open-northland/ui/parts/dom';
import { createUnitPictures, type UnitPictures } from '@open-northland/world-view/knowledge/art';
import { KEY_ATTRIBUTE } from '../controls/control-key.js';
import { type GridLines, rovingGrid } from '../controls/grid.js';
import { createPopover, type Popover } from '../controls/popover.js';
import type { EditorMessages } from '../i18n/index.js';
import { seatChipOf } from '../shell/seat-ink.js';
import type { PlayerChoices } from './choices.js';
import { playedPairs } from './played.js';
import '../controls/controls.css';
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
const STAND_IN = { tribe: 'viking', job: 'civilian' } as const;

/** The families the offered looks are listed under, in order. */
const CLOTHING_FAMILIES = ['team', 'characters', 'other'] as const;
type ClothingFamily = (typeof CLOTHING_FAMILIES)[number];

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
  /** The figure a group's looks are shown on: its first placed person or monster, else a grown viking
   *  man. */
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
  /** The name of a hero or a monster of people `tribe` in trade `job`, a monster's other form by the
   *  form's; undefined for anyone else. */
  const characterName = (tribe: string, job: string): string | undefined => {
    const hero = choices.heroesOf(tribe).find((each) => each.slug === job);
    if (hero !== undefined) return hero.name;
    const monster = choices.monsters.find((each) => each.tribe === tribe && each.job === job);
    return monster?.form ?? monster?.name;
  };
  const found = new Map<string, { readonly name: string; readonly tribe: string }>();
  for (const look of content.jobGraphics) {
    const [recipe, ...more] = look.randomPalettes;
    if (recipe === undefined || more.length > 0 || !recipes.has(recipe) || found.has(recipe)) continue;
    const tribe = tribeSlugs.get(look.tribe) ?? '';
    const name = characterName(tribe, jobSlugs.get(look.job) ?? '');
    if (name !== undefined) found.set(recipe, { name, tribe });
  }
  // Two peoples may give one trade's name to two looks: each then says whose people it is.
  const named = new Map<string, number>();
  for (const { name } of found.values()) named.set(name, (named.get(name) ?? 0) + 1);
  const characters = new Map<string, ClothingLook>(
    [...found].map(([recipe, { name, tribe }]) => [
      recipe,
      {
        family: 'characters',
        recipes: [recipe],
        name:
          (named.get(name) ?? 0) > 1
            ? formatMessage(words.ofPeople, { name, people: choices.name('tribe', tribe) ?? tribe })
            : name,
      },
    ]),
  );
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
      const person = members.find(isFigure);
      const pair = person === undefined ? undefined : playedPairs(script, choices.played)(person);
      // A man of no people is drawn nowhere, so the stand-in wears the look.
      if (person === undefined || pair === undefined) return { ...STAND_IN, colour: undefined };
      const colour = script.seats.find((row) => row.seat === person.seat)?.color;
      return { ...pair, colour };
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

/** The side of a look's picture on its tile and on the pick, in design px. An editor design value. */
const TILE_ART_PX = 52;

/** One tile of the looks: what it lays, its words, the name it shows under its picture, if any, and a
 *  team look's colour with the seats that wear it. */
interface Tile {
  readonly recipes: readonly string[];
  readonly label: string;
  readonly tip: string;
  readonly caption?: string;
  readonly colour?: ColourName | undefined;
  readonly seats?: readonly number[];
  /** Laid over two columns, for its longer words. */
  readonly wide?: boolean;
}

/** Whether `recipes` lay exactly `worn`; nothing is worn while null. */
const wears = (recipes: readonly string[], worn: readonly string[] | null): boolean =>
  worn !== null && recipes.length === worn.length && recipes.every((name, at) => name === worn[at]);

/** A picture of `figure` dressed in `worn`; null where the content draws no such person. */
function lookImage(
  clothing: Clothing,
  figure: ClothingFigure,
  worn: readonly string[],
): HTMLImageElement | null {
  const image = element('img', '');
  image.alt = '';
  return clothing.paint(image, figure, worn, TILE_ART_PX) ? image : null;
}

/** The whole choice of looks, as a grid of tiles. */
export interface ClothingChoice {
  readonly element: HTMLElement;
  /** Offer the looks on `figure`, `worn` chosen, none while null; the team looks mark the seats of
   *  `script` that wear their colour. */
  show(figure: ClothingFigure, worn: readonly string[] | null, script: ScriptDocument): void;
  /** Put the keyboard on the tile chosen. */
  focus(): void;
}

/**
 * The choice of looks: „Jak wybierze gra” and a tile „Strój z mapy” for a mix of the map's own while it
 * is worn, then the team colours, each with its colour and the number of the seat that wears it, the
 * characters by name and the other looks; every tile a picture of the figure dressed in it. A click calls
 * `pick` with the recipes; the tiles take the keys `key.<index>`.
 */
export function createClothingChoice(
  clothing: Clothing,
  words: EditorMessages['objects']['clothing'],
  key: string,
  pick: (recipes: readonly string[]) => void,
): ClothingChoice {
  const choice = element('div', 'editor-clothing');
  choice.setAttribute('role', 'radiogroup');
  choice.setAttribute('aria-label', words.title);
  let lines: HTMLButtonElement[][] = [];
  const roving = rovingGrid(choice, (): GridLines => lines);
  const tileOf = (tile: Tile, figure: ClothingFigure, worn: readonly string[] | null, at: number) => {
    const control = button(
      `on-button editor-clothing__tile${tile.wide === true ? ' editor-clothing__tile--wide' : ''}`,
    );
    control.setAttribute('role', 'radio');
    control.setAttribute('aria-label', tile.label);
    control.setAttribute(KEY_ATTRIBUTE, `${key}.${at}`);
    control.setAttribute('aria-checked', String(wears(tile.recipes, worn)));
    setTip(control, tile.tip);
    const image = lookImage(clothing, figure, tile.recipes);
    if (image !== null) control.append(image);
    if (tile.colour !== undefined) {
      const swatch = element('span', 'editor-clothing__swatch');
      const { fill, ink } = seatChipOf(tile.colour);
      swatch.style.background = fill;
      swatch.style.color = ink;
      write(swatch, (tile.seats ?? []).join(' '));
      control.append(swatch);
    } else if (tile.caption !== undefined || image === null) {
      const name = element('span', 'editor-clothing__name');
      write(name, tile.caption ?? tile.label);
      control.append(name);
    }
    control.addEventListener('click', () => pick(tile.recipes));
    return control;
  };
  return {
    element: choice,
    show(figure, worn, script) {
      const seatsIn = (colour: ColourName | undefined): number[] =>
        script.seats.flatMap((row) => (row.color === colour && row.control !== 'none' ? [row.seat] : []));
      const families: { readonly caption: string; readonly tiles: readonly Tile[] }[] = [
        {
          caption: words.gameFamily,
          tiles: [
            { recipes: [], label: words.game, tip: words.gameTip, caption: words.game, wide: true },
            ...(worn !== null && worn.length > 0 && clothing.lookOf(worn) === null
              ? [{ recipes: worn, label: words.map, tip: words.mapTip, caption: words.map, wide: true }]
              : []),
          ],
        },
        ...CLOTHING_FAMILIES.map((family) => ({
          caption: words.families[family],
          tiles: clothing.looks
            .filter((look) => look.family === family)
            .map((look) => ({
              recipes: look.recipes,
              label: look.name,
              tip: formatMessage(words.tips[family], { name: look.name }),
              // Another look has no name in the game: its number stays in the tooltip.
              ...(family === 'characters' ? { caption: look.name } : {}),
              colour: look.colour,
              seats: seatsIn(look.colour),
            })),
        })),
      ];
      let at = 0;
      lines = [];
      const blocks = families
        .filter((family) => family.tiles.length > 0)
        .map((family) => {
          const caption = element('p', 'editor-clothing__caption');
          write(caption, family.caption);
          const row = element('div', 'editor-clothing__tiles');
          const controls = family.tiles.map((tile) => tileOf(tile, figure, worn, at++));
          lines.push(controls);
          row.append(...controls);
          return [caption, row];
        });
      setChildren(choice, blocks.flat());
      roving.rest();
    },
    focus: () => choice.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus(),
  };
}

/** A people group's clothing as a pick that opens the whole choice. */
export interface ClothingPick {
  /** The button that shows the look worn and opens the choice. */
  readonly element: HTMLButtonElement;
  /** Show `worn` on `figure`; the team looks mark the seats of `script` that wear their colour. */
  show(figure: ClothingFigure, worn: readonly string[], script: ScriptDocument): void;
  /** The choice's popover while it is open. */
  popover(): Popover | null;
  dispose(): void;
}

/**
 * A button with the look worn, drawn large, and its name, that opens the {@link createClothingChoice}
 * in a popover. A pick closes the choice, hands the keyboard back to the button and calls `pick` with
 * the recipes.
 */
export function createClothingPick(
  frame: () => HTMLElement,
  clothing: Clothing,
  words: EditorMessages['objects']['clothing'],
  key: string,
  pick: (recipes: readonly string[]) => void,
): ClothingPick {
  const root = button('editor-pick editor-clothingpick');
  root.setAttribute(KEY_ATTRIBUTE, key);
  let popover: Popover | null = null;
  const choice = createClothingChoice(clothing, words, key, (recipes) => {
    popover?.close();
    pick(recipes);
  });
  const open = (): void => {
    popover ??= createPopover(frame(), root, 'editor-clothingpick__panel', words.title);
    if (popover.body.firstChild !== choice.element) popover.body.append(choice.element);
    popover.toggle();
    if (popover.open) choice.focus();
  };
  root.addEventListener('click', open);
  return {
    element: root,
    show(figure, worn, script) {
      const name = clothing.nameOf(worn);
      const image = lookImage(clothing, figure, worn);
      const label = element('span', 'editor-clothingpick__name');
      write(label, name);
      setChildren(root, image === null ? [label] : [image, label]);
      const named = `${words.title}: ${name}`;
      root.setAttribute('aria-label', named);
      setTip(root, named);
      choice.show(figure, worn, script);
    },
    popover: () => (popover?.open === true ? popover : null),
    dispose: () => popover?.dispose(),
  };
}

/** A look worn, drawn large: `figure` dressed in `worn`, its name beside it. */
export function clothingPicture(
  clothing: Clothing,
  figure: ClothingFigure,
  worn: readonly string[],
): HTMLElement {
  const line = element('span', 'editor-clothing__worn');
  const image = lookImage(clothing, figure, worn);
  if (image !== null) line.append(image);
  const name = element('span', '');
  write(name, clothing.nameOf(worn));
  line.append(name);
  return line;
}
