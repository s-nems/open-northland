import { type Language, MAP_HEROES_BOUNDS, type MapCells } from '@open-northland/data';
import type { ScriptDocument, Seat, StringsDocument } from '@open-northland/data/map-format';
import type { CatalogueText, IdRefusal } from '../../model/index.js';
import { writtenText } from '../../texts/records.js';
import type { TextScriptEdit } from '../script/edit.js';
import {
  assertNode,
  assertSlug,
  assertWithin,
  type Bounds,
  type ModuleEdit,
  type ModuleNode,
  type ModuleOf,
  middleNode,
  moduleEdit,
  moduleOf,
  moduleStep,
  refusedModuleEdit,
  switchModule,
} from './module.js';
import { changedRow, type Rows, rowAt, withoutRow } from './rows.js';

// The heroes of a map's modules (the „Bohaterowie” form of the Mechaniki tab): defenders placed once at
// match start, each holding his ground; the game's map escalation places them.

export type Heroes = ModuleOf<'heroes'>;
export type Hero = Heroes['placed'][number];

/** Why an edit of the heroes left the script as it was: the list is at its longest (`full`), keeps its
 *  last hero (`last`), or a hero carries as many goods as he may (`fullGear`). */
export type HeroRefusal = 'full' | 'last' | 'fullGear';

export type HeroEdit = ModuleEdit<HeroRefusal>;

/** The undo steps of the heroes form, each a key under `rules.addons.heroes.steps`. */
export type HeroStepName =
  | 'on'
  | 'off'
  | 'addHero'
  | 'deleteHero'
  | HeroCell['column']
  | 'addGood'
  | 'deleteGood'
  | 'name';

/** One value of a hero and its new value. A size of the look's full size stores none. */
export type HeroCell =
  | { readonly row: number; readonly column: 'seat'; readonly value: Seat }
  | { readonly row: number; readonly column: 'job' | 'tribe'; readonly value: string }
  | { readonly row: number; readonly column: 'point'; readonly value: ModuleNode }
  | { readonly row: number; readonly column: 'hitpoints' | 'scalePct'; readonly value: number }
  | { readonly row: number; readonly column: 'hero'; readonly value: boolean };

/** A number of a hero. */
export type HeroNumber = 'hitpoints' | 'scalePct';

const {
  placed: mostHeroes,
  minEntries,
  equipment: mostGoods,
  minHitpoints,
  hitpoints: mostHitpoints,
  minScalePct,
  maxScalePct,
  fullScalePct,
  mapPoint,
  slug,
} = MAP_HEROES_BOUNDS;

/** A new hero: a long swordsman with six times a person's hitpoints and the hero's look, the content's
 *  siege map's hero without his gear and size. Editor design values. */
const NEW_HERO_JOB = 'soldier_sword_long';
const NEW_HERO_HITPOINTS = 30_000;

function heroStep(step: HeroStepName, params: CatalogueText['params'] = {}): CatalogueText {
  return moduleStep('heroes', step, params);
}

function heroesEdit(script: ScriptDocument, heroes: Heroes, step: HeroStepName, row: number): HeroEdit {
  return moduleEdit(script, 'heroes', heroes, heroStep(step, { n: row + 1 }));
}

function heroRows(heroes: Heroes): Rows<Hero, Heroes> {
  return {
    rows: heroes.placed,
    put: (placed) => ({ ...heroes, placed: [...placed] }),
    min: minEntries,
    max: mostHeroes,
  };
}

/** A new hero for the script's first seat and its tribe, standing in the middle of a map of `cells`. */
function newHero(script: ScriptDocument, cells: MapCells): Hero | null {
  const first = script.seats[0];
  if (first === undefined) return null;
  const { x, y } = middleNode(cells);
  return {
    seat: first.seat,
    job: NEW_HERO_JOB,
    tribe: first.tribe,
    x,
    y,
    hitpoints: NEW_HERO_HITPOINTS,
    equipment: [],
    hero: true,
  };
}

/** Heroes to switch on: one hero of the first seat in the middle of a map of `cells`. Null on a map
 *  without seats. */
export function blankHeroes(script: ScriptDocument, cells: MapCells): Heroes | null {
  const hero = newHero(script, cells);
  return hero === null ? null : { placed: [hero] };
}

/** Switches the heroes on with `heroes`, which a form kept or {@link blankHeroes} made, or off for
 *  null. */
export function switchHeroes(script: ScriptDocument, heroes: Heroes | null): HeroEdit {
  return switchModule(script, 'heroes', heroes);
}

/** Whether another hero may be placed, or why not. */
export function addHeroRefusal(heroes: Heroes): HeroRefusal | null {
  return heroes.placed.length >= mostHeroes ? 'full' : null;
}

/** A new hero at the end of the list, which repeats the last one without his name. */
export function addHero(script: ScriptDocument): HeroEdit {
  const heroes = moduleOf(script, 'heroes');
  const at = heroes.placed.length;
  const why = addHeroRefusal(heroes);
  if (why !== null) return refusedModuleEdit(script, heroStep('addHero', { n: at + 1 }), why);
  const { name: _, ...last } = rowAt(heroes.placed, at - 1, 'heroes');
  const hero = { ...last, equipment: [...last.equipment] };
  return heroesEdit(script, heroRows(heroes).put([...heroes.placed, hero]), 'addHero', at);
}

/** Hero `row` taken out; the last one stays (`last`). */
export function deleteHero(script: ScriptDocument, row: number): HeroEdit {
  const without = withoutRow(heroRows(moduleOf(script, 'heroes')), row, 'heroes');
  if (without === null) return refusedModuleEdit(script, heroStep('deleteHero', { n: row + 1 }), 'last');
  return heroesEdit(script, without, 'deleteHero', row);
}

/** The bounds of a hero's number. */
export function heroBounds(field: HeroNumber): Bounds {
  return field === 'hitpoints'
    ? { min: minHitpoints, max: mostHitpoints }
    : { min: minScalePct, max: maxScalePct };
}

/** The size hero `hero` draws at, in percent of his look's size. */
export function heroScale(hero: Hero): number {
  return hero.scalePct ?? fullScalePct;
}

/** Hero `hero` with `cell` set. */
function heroWith(hero: Hero, cell: HeroCell): Hero {
  switch (cell.column) {
    case 'seat':
      return { ...hero, seat: cell.value };
    case 'job':
      return { ...hero, job: cell.value };
    case 'tribe':
      return { ...hero, tribe: cell.value };
    case 'point':
      return { ...hero, x: cell.value.x, y: cell.value.y };
    case 'hitpoints':
      return { ...hero, hitpoints: cell.value };
    case 'hero':
      return { ...hero, hero: cell.value };
    case 'scalePct': {
      const { scalePct: _, ...rest } = hero;
      return cell.value === fullScalePct ? rest : { ...rest, scalePct: cell.value };
    }
  }
}

/** Throws for a value the module refuses, which a form never offers; a seat the map lacks included. */
function assertCell(script: ScriptDocument, cell: HeroCell): void {
  switch (cell.column) {
    case 'seat':
      if (!script.seats.some((entry) => entry.seat === cell.value))
        throw new RangeError(`rules: the map has no seat ${cell.value}`);
      break;
    case 'job':
    case 'tribe':
      assertSlug(cell.value, slug);
      break;
    case 'point':
      assertNode(cell.value, mapPoint);
      break;
    case 'hitpoints':
    case 'scalePct':
      assertWithin(cell.value, heroBounds(cell.column));
      break;
    case 'hero':
      break;
  }
}

/** Cell `cell` of a hero set; a value he holds already records no step. */
export function setHeroCell(script: ScriptDocument, cell: HeroCell): HeroEdit {
  assertCell(script, cell);
  const heroes = moduleOf(script, 'heroes');
  const next = changedRow(heroes, heroRows(heroes), cell.row, (hero) => heroWith(hero, cell), 'heroes');
  return heroesEdit(script, next, cell.column, cell.row);
}

/** Good `good` joins hero `row`'s equipment; a good he carries already leaves him as he is. */
export function addHeroGood(script: ScriptDocument, row: number, good: string): HeroEdit {
  assertSlug(good, slug);
  const heroes = moduleOf(script, 'heroes');
  const hero = rowAt(heroes.placed, row, 'heroes');
  if (hero.equipment.includes(good)) return heroesEdit(script, heroes, 'addGood', row);
  if (hero.equipment.length >= mostGoods)
    return refusedModuleEdit(script, heroStep('addGood', { n: row + 1 }), 'fullGear');
  const next = heroRows(heroes).put(
    heroes.placed.map((each, at) => (at === row ? { ...hero, equipment: [...hero.equipment, good] } : each)),
  );
  return heroesEdit(script, next, 'addGood', row);
}

/** Good `index` of hero `row`'s equipment taken out. */
export function deleteHeroGood(script: ScriptDocument, row: number, index: number): HeroEdit {
  const heroes = moduleOf(script, 'heroes');
  const hero = rowAt(heroes.placed, row, 'heroes');
  rowAt(hero.equipment, index, 'equipment');
  const equipment = hero.equipment.filter((_, at) => at !== index);
  const next = heroRows(heroes).put(
    heroes.placed.map((each, at) => (at === row ? { ...hero, equipment } : each)),
  );
  return heroesEdit(script, next, 'deleteGood', row);
}

/**
 * Hero `row`'s name reads `typed` in `language`, as `writtenText` writes a text of the map:
 * into the text he names, or a new one; an emptied name leaves him unnamed, his text to the Texts stage.
 * A new name the map has no text id left for is refused, the hero as he was.
 */
export function setHeroName(
  script: ScriptDocument,
  strings: StringsDocument,
  row: number,
  language: Language,
  typed: string,
): TextScriptEdit & { readonly refused: IdRefusal | null } {
  const heroes = moduleOf(script, 'heroes');
  const hero = rowAt(heroes.placed, row, 'heroes');
  const written = writtenText(strings, hero.name, language, typed);
  const { name: _, ...unnamed } = hero;
  const named = written.id === undefined ? unnamed : { ...unnamed, name: written.id };
  const next =
    written.id === hero.name
      ? heroes
      : heroRows(heroes).put(heroes.placed.map((each, at) => (at === row ? named : each)));
  return {
    ...heroesEdit(script, next, 'name', row),
    baseStrings: strings,
    records: written.records,
    refused: written.refused,
  };
}
