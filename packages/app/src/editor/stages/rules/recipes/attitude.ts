import type { Seat } from '@open-northland/data';
import { playsAsMultiplayer } from '@open-northland/editor/players';
import { attitudeChange, endsByLastStanding } from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { choiceField, type RecipeContext, switchField } from './fields/form.js';
import { type PageDraft, pageChoice, pageField, pageGone, pageWaits } from './fields/page.js';
import { computerSeat, humanSeat, seated, seatField } from './fields/seats.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

const STANCES = ['friend', 'neutral', 'enemy'] as const;
type Stance = (typeof STANCES)[number];

interface Draft {
  player: Seat | null;
  other: Seat | null;
  stance: Stance;
  trigger: TriggerDraft;
  lock: boolean;
  page: PageDraft;
  title: string;
  body: string;
}

/** „Zmiana stosunku”: the two seats, the new attitude between them, when,
 *  whether it locks, and a page. */
export function createAttitudeForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.attitude;
  const blank = (): Draft => ({
    player: null,
    other: null,
    stance: 'friend',
    trigger: blankTrigger('met'),
    lock: false,
    page: 'none',
    title: said.pageLabel,
    body: '',
  });
  let draft = blank();
  const player = (): Seat | null => {
    const seat = draft.player ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const other = (): Seat | null => {
    const seat = draft.other ?? computerSeat(ctx.scope, player());
    return seated(ctx.scope, seat) ? seat : null;
  };
  const playerField = seatField(ctx, 'recipe.attitude.player', said.player, player, (seat) => {
    draft.player = seat;
  });
  const otherField = seatField(ctx, 'recipe.attitude.other', said.other, other, (seat) => {
    draft.other = seat;
  });
  const stance = choiceField(
    ctx,
    'recipe.attitude.stance',
    said.stance,
    () => STANCES.map((id) => ({ id, label: ctx.reading.names.stance(id) })),
    () => draft.stance,
    (id) => {
      draft.stance = STANCES.find((each) => each === id) ?? draft.stance;
    },
  );
  const sameSeat = element('p', 'editor-fieldnote');
  write(sameSeat, said.sameSeat);
  const trigger = triggerFields(ctx, {
    key: 'recipe.attitude.trigger',
    recipe: own.names.attitude,
    draft: () => draft.trigger,
    seats: { player, other },
    except: ['start'],
  });
  const lock = switchField(
    ctx,
    'recipe.attitude.lock',
    said.lock,
    () => draft.lock,
    (on) => {
      draft.lock = on;
    },
  );
  const page = pageField(ctx, {
    key: 'recipe.attitude.page',
    label: said.page,
    optional: true,
    read: () => draft,
    write: (next) => {
      draft.page = next;
    },
    title: (text) => {
      draft.title = text;
    },
    body: (text) => {
      draft.body = text;
    },
  });
  // On a map whose match the game ends by itself, friends left alone win it.
  const friends = noteLine(said.lobbyFriends);
  const seats = element('div', 'editor-addon__grid');
  seats.append(playerField.element, otherField.element, stance.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(
    seats,
    noteLine(said.bothWays),
    sameSeat,
    friends,
    lock.element,
    noteLine(said.lockTip),
    trigger.element,
    page.element,
  );
  const apart = (): boolean => player() === null || player() !== other();

  return {
    players: true,
    element: root,
    show() {
      for (const control of [playerField, otherField, stance, lock, trigger, page]) control.show();
      setHidden(sameSeat, apart());
      const { script } = ctx.scope;
      setHidden(
        friends,
        draft.stance !== 'friend' ||
          !playsAsMultiplayer(ctx.model.meta, ctx.scope.subMap) ||
          !endsByLastStanding(script),
      );
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (player() === null) parts.push(said.parts.player);
      if (other() === null || !apart()) parts.push(said.parts.other);
      parts.push(...trigger.missing());
      if (pageGone(ctx, draft)) parts.push(own.field.page);
      else if (pageWaits(draft)) parts.push(said.parts.body);
      return parts;
    },
    write() {
      const [a, b] = [player(), other()];
      const when = trigger.trigger();
      if (a === null || b === null || when === null)
        throw new Error('rules: the attitude recipe misses a field');
      return attitudeChange(
        ctx.model,
        ctx.scope.subMap,
        {
          player: a,
          other: b,
          stance: draft.stance,
          trigger: when,
          lock: draft.lock,
          page: pageChoice(draft),
        },
        { folder: own.names.attitude, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => trigger.places(),
    reset() {
      draft = blank();
    },
  };
}
