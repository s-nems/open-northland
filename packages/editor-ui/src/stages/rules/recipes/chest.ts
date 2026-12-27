import { GROUND_LAND, type MapNode, type Seat } from '@open-northland/data';
import { groundKindAt, nodeIndex, onLattice } from '@open-northland/editor/objects';
import { CHEST_WATCH_RANGE, chestReward, type PlaceChoice } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { systems } from '@open-northland/sim';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { Tile } from '@open-northland/world-view/picking';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { markPlace } from '../../../marks/rule-marks.js';
import { createShowOnMap } from '../../../shell/map/show-on-map.js';
import type { RecipeContext } from './fields/form.js';
import { nearestObject, objectAt } from './fields/objects.js';
import { humanSeat, liveSeat, seatField } from './fields/seats.js';
import { blankOutcome, formHeading, type OutcomeDraft, outcomeFields } from './outcome.js';
import { blankReward, type RewardDraft, rewardFields, tribeOf } from './reward.js';
import type { RecipeView } from './view.js';

interface Draft extends OutcomeDraft {
  at: MapNode | null;
  player: Seat | null;
  reward: RewardDraft;
}

/** „Skrzynia z własną nagrodą”: the chest, picked on the map or laid where the author clicks, who gets
 *  its reward, the reward, the next objective and a page. */
export function createChestForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.chest;
  const blank = (): Draft => ({
    ...blankOutcome(said.pageLabel),
    at: null,
    player: null,
    reward: blankReward(true),
  });
  let draft = blank();
  const terrain = () => ctx.scope.terrain;
  const chests = (): ReadonlySet<string> => new Set(ctx.choices.chests);
  const chestAt = (hx: number, hy: number): boolean => {
    const name = objectAt(terrain(), hx, hy);
    return name !== null && chests().has(name);
  };
  /** Whether the chest at `(hx, hy)` hands out something of its own: its contents type is one the game's
   *  chest table names a reward for. */
  const full = (hx: number, hy: number): boolean => {
    const contents = terrain().lanes.objectChest[nodeIndex(terrain(), hx, hy)];
    const row = contents === undefined ? undefined : systems.CHEST_CONTENTS.get(contents);
    return row !== undefined && row.kind !== 'nothing';
  };
  /** Why a new chest cannot stand at the draft's node, in a few words; null where it can or one stands. */
  const refusal = (): string | null => {
    const { at } = draft;
    if (at === null || chestAt(at.hx, at.hy)) return null;
    if (ctx.choices.chests.length === 0) return said.noChest;
    const land =
      onLattice(terrain(), at.hx, at.hy) &&
      groundKindAt(terrain(), ctx.grounds, at.hx, at.hy) === GROUND_LAND;
    if (!land) return said.notLand;
    return objectAt(terrain(), at.hx, at.hy) === null ? null : said.taken;
  };
  const player = (): Seat | null => liveSeat(ctx.scope, draft.player ?? humanSeat(ctx.scope));
  const pick = button('on-button editor-recipe__pick', GLYPH.crosshair);
  pick.setAttribute(KEY_ATTRIBUTE, 'recipe.chest.pick');
  pick.append(said.pick);
  setTip(pick, said.pickTip);
  const take = (at: Tile): void => {
    const clicked = { hx: at.col, hy: at.row };
    draft.at = nearestObject(terrain(), clicked, (name) => chests().has(name)) ?? clicked;
    ctx.changed();
    pick.focus({ preventScroll: true });
  };
  pick.addEventListener('click', () => {
    ctx.map.arm({
      purpose: said.banner,
      mouse: said.mouse,
      drag: null,
      stays: false,
      picked: take,
      // Enter on the banner takes the node at the middle of the view.
      enter: take,
      cancelled: () => pick.focus({ preventScroll: true }),
    });
  });
  /** The area around the chest its rule watches. */
  const watchedArea = (node: { readonly hx: number; readonly hy: number }): PlaceMark => ({
    kind: 'area',
    hx: node.hx,
    hy: node.hy,
    size: CHEST_WATCH_RANGE,
    label: said.place,
    lit: true,
  });
  const where = element('span', '');
  const showChest = createShowOnMap(ctx.words.shell);
  const whereLine = element('p', 'editor-note editor-recipe__where');
  whereLine.append(where, showChest.element);
  const refused = element('p', 'editor-fieldnote');
  const seat = seatField(ctx, 'recipe.chest.player', said.player, player, (next) => {
    draft.player = next;
  });
  /** Men and a vehicle appear at a new point at the chest. */
  const at = (): PlaceChoice<'point'> | null =>
    draft.at === null ? null : { place: { kind: 'point', ...draft.at }, label: said.place };
  const reward = rewardFields(ctx, {
    recipe: own.names.chest,
    draft: () => draft.reward,
    optional: true,
    player,
    at,
    kinds: ['goods', 'units', 'vehicle'],
  });
  const after = outcomeFields(ctx, {
    key: 'recipe.chest',
    recipe: own.names.chest,
    draft: () => draft,
    parts: { next: true, page: { label: said.page, optional: true } },
    seat: player,
  });
  const root = element('div', 'editor-recipe__fields');
  root.append(
    pick,
    whereLine,
    refused,
    noteLine(said.opened),
    seat.element,
    formHeading(own.reward.title),
    reward.element,
    formHeading(own.outcome.title),
    after.element,
  );
  return {
    players: true,
    element: root,
    show() {
      for (const control of [seat, reward, after]) control.show();
      const { at: node } = draft;
      const stands = node !== null && chestAt(node.hx, node.hy);
      const words = stands && full(node.hx, node.hy) ? said.empties : stands ? said.stands : said.lays;
      write(where, node === null ? said.none : formatMessage(words, { x: node.hx, y: node.hy }));
      // The area the chest's rule watches, as the map draws it.
      showChest.set(
        node === null ? null : () => ctx.map.showPlace(markPlace(watchedArea(node), ctx.picks.nodes)),
      );
      const why = refusal();
      write(refused, why ?? '');
      setHidden(refused, why === null);
    },
    missing() {
      const gaps: string[] = [];
      if (draft.at === null || refusal() !== null) gaps.push(said.parts.chest);
      if (player() === null) gaps.push(said.parts.player);
      gaps.push(...reward.missing(), ...after.missing());
      if (draft.reward.kind === 'none' && !after.does()) gaps.push(own.outcome.parts.something);
      return gaps;
    },
    write() {
      const node = draft.at;
      const seatOf = player();
      const outcome = after.outcome();
      if (node === null || seatOf === null || outcome === null)
        throw new Error('rules: the chest recipe misses a field');
      const stands = chestAt(node.hx, node.hy);
      const name = stands ? objectAt(terrain(), node.hx, node.hy) : (ctx.choices.chests[0] ?? null);
      if (name === null) throw new Error('rules: the content has no chest');
      return chestReward(
        ctx.model,
        ctx.scope.subMap,
        {
          at: node,
          chest: { name, stands, full: stands && full(node.hx, node.hy) },
          player: seatOf,
          reward: reward.reward(tribeOf(ctx, seatOf)),
          after: { next: outcome.next, page: outcome.page },
        },
        { folder: own.names.chest, rule: said.rule, page: said.pageLabel, place: said.place },
        ctx.reading.names.people,
      );
    },
    places(): readonly PlaceMark[] {
      const { at: node } = draft;
      return node === null ? [] : [watchedArea(node)];
    },
    reset() {
      draft = blank();
    },
  };
}
