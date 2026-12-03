import { hexDistanceBetween, type Seat, type SubMapId } from '@open-northland/data';
import { isFigure } from '@open-northland/editor/objects';
import { type PlaceChoice, subMapTrip } from '@open-northland/editor/rules';
import type { AreaId, Place } from '@open-northland/map-format';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { shownLabel } from '../../../reading/names.js';
import { placeWhere } from '../../../rule-lines/entries.js';
import { choiceField, type RecipeContext } from './fields/form.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import { humanSeat, seated, seatField } from './fields/seats.js';
import { liveReacher, type ReacherDraft, reacherField } from './trigger.js';
import type { RecipeView } from './view.js';

interface Draft {
  who: ReacherDraft;
  entrance: PlaceChoice<'area'> | null;
  subMap: SubMapId | null;
  exit: AreaId | null;
  player: Seat | null;
}

/** „Wejście do mapy podrzędnej”: who enters where, which sub-map, and the area of the sub-map whose
 *  reaching brings the seat back. */
export function createSubMapForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.subMap;
  const blank = (): Draft => ({ who: null, entrance: null, subMap: null, exit: null, player: null });
  let draft = blank();
  const values = { words: ctx.words.rules, reading: ctx.reading };
  /** The sub-maps the shown map may start: every one but itself. */
  const targets = (): readonly SubMapId[] =>
    [...ctx.model.subMaps.keys()].filter((id) => id !== ctx.scope.subMap);
  const target = (): SubMapId | null => {
    const id = draft.subMap ?? targets()[0] ?? null;
    return id !== null && targets().includes(id) ? id : null;
  };
  const exits = () => {
    const id = target();
    const scope = id === null ? undefined : ctx.model.subMaps.get(id);
    return (scope?.script.places ?? []).filter((place) => place.kind === 'area');
  };
  const exit = (): AreaId | null => {
    const held = exits().find((place) => place.id === draft.exit);
    return held === undefined || held.kind !== 'area' ? null : held.id;
  };
  /** Whether a person or vehicle of `seat` placed in the sub-map stands in its area `area`: the return
   *  rule, on as the sub-map loads, would send the seat straight back. */
  const crowded = (area: Place, seat: Seat | null): boolean => {
    const id = target();
    const units = id === null ? [] : (ctx.model.subMaps.get(id)?.script.units ?? []);
    return (
      area.kind === 'area' &&
      units.some(
        (unit) =>
          (isFigure(unit) || unit.kind === 'vehicle') &&
          unit.seat === seat &&
          hexDistanceBetween(unit.hx, unit.hy, area.hx, area.hy) <= area.range,
      )
    );
  };
  const who = (): ReacherDraft => {
    const seat = humanSeat(ctx.scope);
    return draft.who ?? (seat === null ? null : { seat });
  };
  const player = (): Seat | null => {
    const reaching = who();
    const seat =
      draft.player ?? (reaching !== null && 'seat' in reaching ? reaching.seat : humanSeat(ctx.scope));
    return seated(ctx.scope, seat) ? seat : null;
  };
  const reacher = reacherField(ctx, 'recipe.subMap.who', said.who, who, (next) => {
    draft.who = next;
  });
  const entrance = placeField(ctx, {
    key: 'recipe.subMap.entrance',
    label: said.entrance,
    kind: 'area',
    recipe: own.names.subMap,
    proposed: said.entranceProposed,
    read: () => draft.entrance,
    write: (choice) => {
      draft.entrance = choice;
    },
  });
  const subMap = choiceField(
    ctx,
    'recipe.subMap.subMap',
    said.subMap,
    () => [
      { id: '', label: own.field.choose, disabled: true },
      ...targets().map((id) => ({ id, label: ctx.reading.names.subMap(id) ?? id })),
    ],
    () => target() ?? '',
    (id) => {
      const next = targets().find((each) => each === id);
      if (next !== undefined && next !== draft.subMap) {
        draft.subMap = next;
        draft.exit = null;
      }
    },
  );
  const exitField = choiceField(
    ctx,
    'recipe.subMap.exit',
    said.exit,
    () => [
      { id: '', label: own.field.choose, disabled: true },
      ...exits().map((place) => {
        const name = shownLabel(place.label) ?? placeWhere(place, values);
        return {
          id: place.id,
          label: crowded(place, player()) ? formatMessage(said.exitBusy, { name }) : name,
        };
      }),
    ],
    () => exit() ?? '',
    (id) => {
      const held = exits().find((place) => place.id === id);
      if (held !== undefined && held.kind === 'area') draft.exit = held.id;
    },
  );
  const leaver = seatField(ctx, 'recipe.subMap.player', said.player, player, (seat) => {
    draft.player = seat;
  });
  const none = element('p', 'editor-note');
  const noExit = noteLine(said.noExit);
  const lands = noteLine(said.lands);
  const busy = element('p', 'editor-fieldnote');
  const grid = element('div', 'editor-addon__grid');
  grid.append(reacher.element, entrance.element, subMap.element, exitField.element, leaver.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(none, grid, busy, noExit, lands);
  return {
    players: true,
    element: root,
    show() {
      for (const control of [reacher, entrance, subMap, exitField, leaver]) control.show();
      write(none, formatMessage(said.none, { list: ctx.words.subMaps.list.heading }));
      setHidden(none, targets().length > 0);
      setHidden(noExit, target() === null || exits().length > 0);
      const area = exits().find((place) => place.id === exit());
      const seat = player();
      const back = area !== undefined && seat !== null && crowded(area, seat);
      write(busy, back ? formatMessage(said.exitTaken, { player: ctx.reading.names.seatText(seat) }) : '');
      setHidden(busy, !back);
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const gaps: string[] = [];
      if (liveReacher(ctx, who()) === null) gaps.push(said.parts.who);
      if (liveChoice(ctx, draft.entrance) === null) gaps.push(said.parts.entrance);
      if (target() === null) gaps.push(said.parts.subMap);
      else if (exit() === null) gaps.push(said.parts.exit);
      if (player() === null) gaps.push(said.parts.player);
      return gaps;
    },
    write() {
      const reaching = liveReacher(ctx, who());
      const enter = liveChoice(ctx, draft.entrance);
      const id = target();
      const out = exit();
      const seat = player();
      if (reaching === null || enter === null || id === null || out === null || seat === null)
        throw new Error('rules: the sub-map recipe misses a field');
      return subMapTrip(
        ctx.model,
        ctx.scope.subMap,
        { who: reaching, entrance: enter, subMap: id, player: seat, exit: out },
        { folder: own.names.subMap, enter: said.enterRule, leave: said.leaveRule },
      );
    },
    places: () =>
      [placeMark(ctx, draft.entrance, said.entranceProposed)].flatMap((mark) =>
        mark === null ? [] : [mark],
      ),
    reset() {
      draft = blank();
    },
  };
}
