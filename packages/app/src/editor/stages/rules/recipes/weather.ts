import {
  blankGoal,
  blankResult,
  LIGHT_MOODS,
  type LightMood,
  type PlaceChoice,
  type Sky,
  slotPick,
  weatherChange,
} from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { choiceField, numberField, type RecipeContext } from './fields/form.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import { humanSeat } from './fields/seats.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

/** Editor design values: rain or snow starts at a fifth of the full density, counted in hundredths of
 *  it as the form asks for it, and a change for a time lasts five minutes to start with. */
const DEFAULT_DENSITY = 20;
const DEFAULT_SECONDS = 300;
/** A density of none clears the weather, so rain or snow takes at least one. */
const LEAST_DENSITY = 1;
const LEAST_SECONDS = 1;
const KEEP = 'keep';
const SKIES = [KEEP, 'rain', 'snow', 'clear'] as const;
const LIGHTS = [KEEP, ...(Object.keys(LIGHT_MOODS) as LightMood[])] as const;
const WHOLE_MAP = 'wholeMap';
const SQUARE = 'square';
const FOR_GOOD = 'forGood';
const FOR_A_TIME = 'forATime';

interface Draft {
  sky: (typeof SKIES)[number];
  density: number;
  whole: boolean;
  square: PlaceChoice<'square'> | null;
  light: (typeof LIGHTS)[number];
  trigger: TriggerDraft;
  lasts: boolean;
  seconds: number;
}

/** „Pogoda i światło”: what weather where and what light over the map, when, and for how long. */
export function createWeatherForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.weather;
  const time = slotPick({ list: 'conditions', line: blankGoal('timePassed') }, 'seconds');
  const thickest = slotPick({ list: 'actions', line: blankResult('setWeather') }, 'density');
  // The form counts a density in the steps a line stores it by.
  const step = thickest.kind === 'density' ? thickest.step : 1;
  const blank = (): Draft => ({
    sky: 'snow',
    density: DEFAULT_DENSITY,
    whole: true,
    square: null,
    light: KEEP,
    trigger: blankTrigger('time'),
    lasts: false,
    seconds: DEFAULT_SECONDS,
  });
  let draft = blank();
  const sky = choiceField(
    ctx,
    'recipe.weather.sky',
    said.sky,
    () => SKIES.map((id) => ({ id, label: said.skies[id] })),
    () => draft.sky,
    (id) => {
      draft.sky = SKIES.find((each) => each === id) ?? draft.sky;
    },
  );
  const density = numberField(ctx, {
    key: 'recipe.weather.density',
    label: said.density,
    read: () => draft.density,
    write: (value) => {
      draft.density = value;
    },
    min: LEAST_DENSITY,
    max: thickest.kind === 'density' ? thickest.max / step : LEAST_DENSITY,
  });
  const where = choiceField(
    ctx,
    'recipe.weather.where',
    said.where,
    () => [
      { id: WHOLE_MAP, label: said.wholeMap },
      { id: SQUARE, label: said.inSquare },
    ],
    () => (draft.whole ? WHOLE_MAP : SQUARE),
    (id) => {
      draft.whole = id === WHOLE_MAP;
    },
  );
  const square = placeField(ctx, {
    key: 'recipe.weather.square',
    label: said.square,
    kind: 'square',
    recipe: own.names.weather,
    proposed: said.squareProposed,
    read: () => draft.square,
    write: (choice) => {
      draft.square = choice;
    },
  });
  const light = choiceField(
    ctx,
    'recipe.weather.light',
    said.light,
    () => LIGHTS.map((id) => ({ id, label: said.lights[id] })),
    () => draft.light,
    (id) => {
      draft.light = LIGHTS.find((each) => each === id) ?? draft.light;
    },
  );
  const trigger = triggerFields(ctx, {
    key: 'recipe.weather.trigger',
    recipe: own.names.weather,
    draft: () => draft.trigger,
    seats: { player: () => humanSeat(ctx.scope), other: () => null },
  });
  const lasts = choiceField(
    ctx,
    'recipe.weather.lasts',
    said.lasts,
    () => [
      { id: FOR_GOOD, label: said.forGood },
      { id: FOR_A_TIME, label: said.forATime },
    ],
    () => (draft.lasts ? FOR_A_TIME : FOR_GOOD),
    (id) => {
      draft.lasts = id === FOR_A_TIME;
    },
  );
  const seconds = numberField(ctx, {
    key: 'recipe.weather.seconds',
    label: said.seconds,
    read: () => draft.seconds,
    write: (value) => {
      draft.seconds = value;
    },
    min: LEAST_SECONDS,
    max: time.kind === 'time' ? time.max : LEAST_SECONDS,
    clock: true,
  });
  const back = element('p', 'editor-note');
  const lightNote = noteLine(said.lightNote);
  // Other rules that tint the ground and this light write over each other.
  const elsewhere = element('p', 'editor-fieldnote');
  write(elsewhere, said.tintElsewhere);
  /** Whether a rule of the map tints the ground. */
  const tintedElsewhere = (): boolean =>
    ctx.scope.script.folders.some((folder) =>
      folder.rules.some((rule) =>
        rule.actions.some((line) => line.kind === 'tintArea' || line.kind === 'tintLandInArea'),
      ),
    );
  const weather = element('div', 'editor-addon__grid');
  weather.append(sky.element, density.element, where.element, square.element, light.element);
  const length = element('div', 'editor-addon__grid');
  length.append(lasts.element, seconds.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(weather, lightNote, elsewhere, trigger.element, length, back);
  const falls = (): boolean => draft.sky === 'rain' || draft.sky === 'snow';
  const changesSky = (): boolean => draft.sky !== KEEP;
  /** The weather the draft sets; null to keep it. */
  const skyOf = (): Sky | null => {
    if (draft.sky === KEEP) return null;
    if (draft.sky === 'clear') return { kind: 'clear' };
    return { kind: draft.sky, density: draft.density * step };
  };
  return {
    players: false,
    element: root,
    show() {
      for (const control of [sky, where, light, trigger, lasts]) control.show();
      setHidden(density.element, !falls());
      if (falls()) density.show();
      setHidden(where.element, !changesSky());
      const local = changesSky() && !draft.whole;
      setHidden(square.element, !local);
      if (local) square.show();
      const lights = draft.light !== KEEP;
      setHidden(lightNote, !lights);
      setHidden(elsewhere, !lights || !tintedElsewhere());
      setHidden(seconds.element, !draft.lasts);
      // The return clears what the change set: the weather, the light or both.
      write(back, changesSky() ? (lights ? said.backBoth : said.backSky) : said.backLight);
      setHidden(back, !draft.lasts || (!changesSky() && !lights));
      if (draft.lasts) seconds.show();
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const gaps: string[] = [];
      if (draft.sky === KEEP && draft.light === KEEP) gaps.push(said.parts.change);
      if (changesSky() && !draft.whole && liveChoice(ctx, draft.square) === null)
        gaps.push(said.parts.square);
      gaps.push(...trigger.missing());
      return gaps;
    },
    write() {
      const when = trigger.trigger();
      const at = draft.whole ? WHOLE_MAP : liveChoice(ctx, draft.square);
      if (when === null || at === null) throw new Error('rules: the weather recipe misses a field');
      return weatherChange(
        ctx.model,
        ctx.scope.subMap,
        {
          sky: skyOf(),
          where: at,
          light: draft.light === KEEP ? null : draft.light,
          trigger: when,
          seconds: draft.lasts ? draft.seconds : null,
        },
        { folder: own.names.weather, rule: said.rule, back: said.backRule, wholeMap: said.wholeMapPlace },
      );
    },
    places: () => [
      ...trigger.places(),
      ...(changesSky() && !draft.whole ? [placeMark(ctx, draft.square, said.squareProposed)] : []).flatMap(
        (mark) => (mark === null ? [] : [mark]),
      ),
    ],
    reset() {
      draft = blank();
    },
  };
}
