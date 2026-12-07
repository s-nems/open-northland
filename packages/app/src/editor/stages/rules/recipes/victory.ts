import type { Seat } from '@open-northland/data';
import { playsAsMultiplayer } from '@open-northland/editor/players';
import { endsByLastStanding, victory } from '@open-northland/editor/rules';
import { element } from '../../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import type { RecipeContext } from './fields/form.js';
import { pageChoice, pageField, pageGone, pageWaits } from './fields/page.js';
import { computerSeat, humanSeat, seated, seatField } from './fields/seats.js';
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
  const winner = (): Seat | null => {
    const seat = draft.winner ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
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
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const gaps: string[] = [];
      if (winner() === null) gaps.push(said.parts.winner);
      gaps.push(...trigger.missing());
      if (pageGone(ctx, draft)) gaps.push(own.field.page);
      else if (pageWaits(draft)) gaps.push(own.outcome.parts.body);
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
