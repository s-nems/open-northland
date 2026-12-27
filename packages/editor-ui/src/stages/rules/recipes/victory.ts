import type { Seat } from '@open-northland/data';
import { playsAsMultiplayer } from '@open-northland/editor/players';
import { endsByLastStanding, victory } from '@open-northland/editor/rules';
import { element } from '@open-northland/ui/parts/dom';
import { noteLine } from '../../../controls/note.js';
import type { RecipeContext } from './fields/form.js';
import { pageChoice, pageField, pageGaps } from './fields/page.js';
import { computerSeat, humanSeat, liveSeat, seatField } from './fields/seats.js';
import { blankOutcome, type OutcomeDraft } from './outcome.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

interface Draft extends OutcomeDraft {
  winner: Seat | null;
  trigger: TriggerDraft;
}

/** „Wygrana po celu”: after which rule or on reaching where, who wins, and a page. */
export function createVictoryForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.victory;
  const blank = (): Draft => ({
    ...blankOutcome(said.pageLabel),
    winner: null,
    trigger: blankTrigger('rule'),
  });
  let draft = blank();
  const winner = (): Seat | null => liveSeat(ctx.scope, draft.winner ?? humanSeat(ctx.scope));
  const seat = seatField(ctx, 'recipe.victory.winner', said.winner, winner, (next) => {
    draft.winner = next;
  });
  const trigger = triggerFields(ctx, {
    key: 'recipe.victory.trigger',
    recipe: own.names.victory,
    draft: () => draft.trigger,
    seats: { player: winner, other: () => computerSeat(ctx.scope, winner()) },
    except: ['start'],
  });
  const page = pageField(ctx, {
    key: 'recipe.victory.page',
    label: said.page,
    optional: true,
    draft: () => draft,
  });
  // On a map listed for multiplayer the win changes how the whole room's match ends.
  const lobby = element('div', 'editor-recipe__lobby');
  const root = element('div', 'editor-recipe__fields');
  root.append(seat.element, trigger.element, page.element, lobby);
  return {
    players: true,
    element: root,
    show() {
      for (const control of [seat, trigger, page]) control.show();
      const { script } = ctx.scope;
      const room = playsAsMultiplayer(ctx.model.meta, ctx.scope.subMap);
      lobby.replaceChildren(
        ...(room && endsByLastStanding(script) ? [noteLine(said.lobbyLastStanding)] : []),
        ...(room ? [noteLine(own.field.lobbyDisable)] : []),
      );
    },
    missing() {
      const gaps: string[] = [];
      if (winner() === null) gaps.push(said.parts.winner);
      gaps.push(...trigger.missing());
      gaps.push(...pageGaps(ctx, draft, own.outcome.parts.body));
      return gaps;
    },
    write() {
      const seatOf = winner();
      const when = trigger.trigger();
      if (seatOf === null || when === null) throw new Error('rules: the victory recipe misses a field');
      return victory(
        ctx.model,
        ctx.scope.subMap,
        { winner: seatOf, trigger: when, page: pageChoice(draft) },
        { folder: own.names.victory, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => trigger.places(),
    reset() {
      draft = blank();
    },
  };
}
