import type { Seat } from '@open-northland/data';
import { meeting } from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { type RecipeContext, switchField } from './fields/form.js';
import { computerSeat, humanSeat, seated, seatField } from './fields/seats.js';
import { blankOutcome, formHeading, type OutcomeDraft, outcomeFields } from './outcome.js';
import { blankOffer, type OfferDraft, offerFields } from './tribute.js';
import type { RecipeView } from './view.js';

interface Draft extends OutcomeDraft {
  player: Seat | null;
  other: Seat | null;
  tribute: boolean;
  offer: OfferDraft;
}

/** „Spotkanie plemienia”: who meets whom, what is revealed, the next objective, a page, and whether a
 *  tribute opens. */
export function createMeetingForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.meeting;
  const blank = (): Draft => ({
    ...blankOutcome(said.pageLabel, 'new'),
    player: null,
    other: null,
    tribute: false,
    offer: blankOffer(),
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
  const playerField = seatField(ctx, 'recipe.meeting.player', said.player, player, (seat) => {
    draft.player = seat;
  });
  const otherField = seatField(ctx, 'recipe.meeting.other', said.other, other, (seat) => {
    draft.other = seat;
  });
  const sameSeat = element('p', 'editor-fieldnote');
  write(sameSeat, said.sameSeat);
  const after = outcomeFields(ctx, {
    key: 'recipe.meeting',
    recipe: own.names.meeting,
    draft: () => draft,
    parts: { reveal: true, next: true, page: { label: said.page, optional: true } },
    seat: player,
  });
  const tribute = switchField(
    ctx,
    'recipe.meeting.tribute',
    said.tribute,
    () => draft.tribute,
    (on) => {
      draft.tribute = on;
    },
  );
  const offer = offerFields(ctx, {
    recipe: own.names.meeting,
    draft: () => draft.offer,
    buyer: player,
    seller: other,
  });
  const seats = element('div', 'editor-addon__grid');
  seats.append(playerField.element, otherField.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(seats, sameSeat, formHeading(own.outcome.title), after.element, tribute.element, offer.element);
  const apart = (): boolean => player() === null || player() !== other();
  return {
    players: true,
    element: root,
    show() {
      for (const control of [playerField, otherField, after, tribute]) control.show();
      setHidden(sameSeat, apart());
      setHidden(offer.element, !draft.tribute);
      if (draft.tribute) offer.show();
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const gaps: string[] = [];
      if (player() === null || other() === null || !apart()) gaps.push(said.parts.met);
      gaps.push(...after.missing(), ...(draft.tribute ? offer.missing() : []));
      if (!after.does() && !draft.tribute) gaps.push(own.outcome.parts.something);
      return gaps;
    },
    write() {
      const [a, b] = [player(), other()];
      const outcome = after.outcome();
      const offered = draft.tribute ? offer.offer() : null;
      if (a === null || b === null || outcome === null || (draft.tribute && offered === null))
        throw new Error('rules: the meeting recipe misses a field');
      return meeting(
        ctx.model,
        ctx.scope.subMap,
        { player: a, other: b, after: outcome, tribute: offered },
        {
          folder: own.names.meeting,
          rule: said.rule,
          page: said.pageLabel,
          paid: own.tribute.paid,
          tribute: own.tribute.tributeName,
        },
        ctx.reading.names.people,
      );
    },
    places: () => [...after.places(), ...(draft.tribute ? offer.places() : [])],
    reset() {
      draft = blank();
    },
  };
}
