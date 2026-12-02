import {
  animalLair,
  blankGoal,
  LAIR_RANGE,
  type PlaceChoice,
  RANGE_MAX,
  slotPick,
} from '@open-northland/editor/rules';
import { element } from '../../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { choiceField, contentEntries, numberField, type RecipeContext } from './fields/form.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import type { RecipeView } from './view.js';

/** Editor design values: a lair adds an animal every two minutes up to five, to start with. */
const DEFAULT_SECONDS = 120;
const DEFAULT_MOST = 5;
/** A lair waits at least a second between two animals and holds at least one. */
const LEAST_SECONDS = 1;
const LEAST_MOST = 1;

interface Draft {
  point: PlaceChoice<'point'> | null;
  species: string | null;
  seconds: number;
  most: number;
  range: number;
}

/** „Legowisko zwierząt”: where the animals appear, which wild species, every how long, up to how many,
 *  and how far round the lair counts them. */
export function createLairForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.lair;
  const time = slotPick({ list: 'conditions', line: blankGoal('timePassed') }, 'seconds');
  const count = slotPick({ list: 'conditions', line: blankGoal('animalCountInArea') }, 'count');
  const blank = (): Draft => ({
    point: null,
    species: null,
    seconds: DEFAULT_SECONDS,
    most: DEFAULT_MOST,
    range: LAIR_RANGE,
  });
  let draft = blank();
  const point = placeField(ctx, {
    key: 'recipe.lair.point',
    label: said.point,
    kind: 'point',
    recipe: own.names.lair,
    proposed: said.pointProposed,
    read: () => draft.point,
    write: (choice) => {
      draft.point = choice;
    },
  });
  const species = choiceField(
    ctx,
    'recipe.lair.species',
    said.species,
    () => [{ id: '', label: own.field.choose, disabled: true }, ...contentEntries(ctx.choices.wildSpecies)],
    () => draft.species ?? '',
    (slug) => {
      draft.species = slug;
    },
  );
  const seconds = numberField(ctx, {
    key: 'recipe.lair.seconds',
    label: said.seconds,
    read: () => draft.seconds,
    write: (value) => {
      draft.seconds = value;
    },
    min: LEAST_SECONDS,
    max: time.kind === 'time' ? time.max : LEAST_SECONDS,
    clock: true,
  });
  const most = numberField(ctx, {
    key: 'recipe.lair.most',
    label: said.most,
    read: () => draft.most,
    write: (value) => {
      draft.most = value;
    },
    min: LEAST_MOST,
    max: count.kind === 'number' ? count.max : LEAST_MOST,
  });
  const range = numberField(ctx, {
    key: 'recipe.lair.range',
    label: said.range,
    read: () => draft.range,
    write: (value) => {
      draft.range = value;
    },
    min: LAIR_RANGE,
    max: RANGE_MAX,
  });
  range.element.append(noteLine(said.rangeNote));
  const grid = element('div', 'editor-addon__grid');
  grid.append(point.element, species.element, seconds.element, most.element, range.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(grid, noteLine(said.shared), noteLine(said.dense));
  return {
    players: false,
    element: root,
    show() {
      for (const control of [point, species, seconds, most, range]) control.show();
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const gaps: string[] = [];
      if (liveChoice(ctx, draft.point) === null) gaps.push(said.parts.point);
      if (draft.species === null) gaps.push(said.parts.species);
      return gaps;
    },
    write() {
      const at = liveChoice(ctx, draft.point);
      if (at === null || draft.species === null) throw new Error('rules: the lair recipe misses a field');
      return animalLair(
        ctx.model,
        ctx.scope.subMap,
        { point: at, species: draft.species, seconds: draft.seconds, most: draft.most, range: draft.range },
        { folder: own.names.lair, full: said.full, spawn: said.spawn, area: said.area },
      );
    },
    places(): readonly PlaceMark[] {
      const at = placeMark(ctx, draft.point, said.pointProposed);
      if (at === null) return [];
      // The area the lair counts its animals in, round the point.
      return [at, { ...at, kind: 'area', size: draft.range, label: said.area }];
    },
    reset() {
      draft = blank();
    },
  };
}
