import type { Seat } from '@open-northland/data/map-format';
import { type PlaceChoice, revealArea } from '@open-northland/editor/rules';
import { element, setHidden } from '../../../../../hud/dom/parts/dom.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { noteLine } from '../listing.js';
import {
  choiceField,
  type FormControl,
  humanSeat,
  liveChoice,
  placeField,
  placeMark,
  type RecipeContext,
  seated,
  seatField,
  switchField,
} from './fields.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

const WHOLE_MAP = 'wholeMap';
const AREA = 'area';

/** What the author set for a reveal: an area of the map or the whole map. */
export interface RevealDraft {
  whole: boolean;
  area: PlaceChoice<'area'> | null;
}

/** „Co odkryć”: an area, picked like any place, or the whole map. */
export interface RevealFields extends FormControl {
  /** The area or the whole map the draft holds; null while the area is missing. */
  value(): PlaceChoice<'area'> | 'wholeMap' | null;
  places(): readonly PlaceMark[];
}

export function revealFields(
  ctx: RecipeContext,
  options: { readonly key: string; readonly recipe: string; readonly draft: () => RevealDraft },
): RevealFields {
  const said = ctx.words.rules.recipes.reveal;
  const { draft } = options;
  const what = choiceField(
    ctx,
    `${options.key}.what`,
    said.what,
    () => [
      { id: AREA, label: said.area },
      { id: WHOLE_MAP, label: said.wholeMap },
    ],
    () => (draft().whole ? WHOLE_MAP : AREA),
    (id) => {
      draft().whole = id === WHOLE_MAP;
    },
  );
  const area = placeField(ctx, {
    key: `${options.key}.area`,
    label: said.area,
    kind: 'area',
    recipe: options.recipe,
    proposed: said.areaProposed,
    read: () => draft().area,
    write: (choice) => {
      draft().area = choice;
    },
  });
  const root = element('div', 'editor-addon__grid');
  root.append(what.element, area.element);
  return {
    element: root,
    show() {
      what.show();
      setHidden(area.element, draft().whole);
      if (!draft().whole) area.show();
    },
    value: () => (draft().whole ? WHOLE_MAP : liveChoice(ctx, draft().area)),
    places() {
      const mark = draft().whole ? null : placeMark(ctx, draft().area, said.areaProposed);
      return mark === null ? [] : [mark];
    },
  };
}

interface Draft {
  player: Seat | null;
  reveal: RevealDraft;
  trigger: TriggerDraft;
  camera: boolean;
  point: PlaceChoice<'point'> | null;
}

/** „Odkryj obszar” (RULES.md section 5, recipe 7): for whom, the area or the whole map, when, and where
 *  the camera goes after. */
export function createRevealForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.reveal;
  const blank = (): Draft => ({
    player: null,
    reveal: { whole: false, area: null },
    trigger: blankTrigger('start'),
    camera: false,
    point: null,
  });
  let draft = blank();
  const player = (): Seat | null => {
    const seat = draft.player ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const seat = seatField(ctx, 'recipe.reveal.player', said.player, player, (next) => {
    draft.player = next;
  });
  const reveal = revealFields(ctx, {
    key: 'recipe.reveal',
    recipe: own.names.reveal,
    draft: () => draft.reveal,
  });
  const trigger = triggerFields(ctx, {
    key: 'recipe.reveal.trigger',
    recipe: own.names.reveal,
    kinds: ['start', 'time', 'rule'],
    draft: () => draft.trigger,
    seats: { player, other: () => null },
  });
  const camera = switchField(
    ctx,
    'recipe.reveal.camera',
    said.camera,
    () => draft.camera,
    (on) => {
      draft.camera = on;
    },
  );
  const point = placeField(ctx, {
    key: 'recipe.reveal.point',
    label: said.point,
    kind: 'point',
    recipe: own.names.reveal,
    proposed: said.pointProposed,
    read: () => draft.point,
    write: (choice) => {
      draft.point = choice;
    },
  });
  const room = noteLine(own.field.lobbyCamera);
  const seats = element('div', 'editor-addon__grid');
  seats.append(seat.element);
  const cameraLine = element('div', 'editor-addon__grid');
  cameraLine.append(camera.element, point.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(seats, reveal.element, trigger.element, cameraLine, room);

  return {
    players: true,
    element: root,
    show() {
      seat.show();
      reveal.show();
      trigger.show();
      camera.show();
      setHidden(point.element, !draft.camera);
      if (draft.camera) point.show();
      setHidden(room, !draft.camera || ctx.scope.script.lobby === undefined);
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (player() === null) parts.push(said.parts.player);
      if (reveal.value() === null) parts.push(said.parts.area);
      parts.push(...trigger.missing());
      if (draft.camera && liveChoice(ctx, draft.point) === null) parts.push(said.parts.point);
      return parts;
    },
    write() {
      const seatOf = player();
      const area = reveal.value();
      const when = trigger.trigger();
      const at = draft.camera ? liveChoice(ctx, draft.point) : null;
      if (seatOf === null || area === null || when === null || (draft.camera && at === null))
        throw new Error('rules: the reveal recipe misses a field');
      return revealArea(
        ctx.model,
        ctx.scope.subMap,
        { player: seatOf, area, trigger: when, camera: at },
        { folder: own.names.reveal, rule: said.rule },
      );
    },
    places: () => [
      ...reveal.places(),
      ...trigger.places(),
      ...(draft.camera ? [placeMark(ctx, draft.point, said.pointProposed)] : []).flatMap((mark) =>
        mark === null ? [] : [mark],
      ),
    ],
    reset() {
      draft = blank();
    },
  };
}
