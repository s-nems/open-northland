import type { Seat } from '@open-northland/data/map-format';
import { takeOver } from '@open-northland/editor/rules';
import { element } from '../../../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import type { RecipeContext } from './fields/form.js';
import { humanSeat, seated, seatField } from './fields/seats.js';
import { type HeroDraft, heroField } from './hero.js';
import { blankOutcome, type OutcomeDraft, outcomeFields } from './outcome.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

interface Draft extends OutcomeDraft {
  hero: HeroDraft;
  player: Seat | null;
  trigger: TriggerDraft;
}

/** „Postać dołącza”: who joins, to whom, when, the next objective and a page. */
export function createJoinsForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.joins;
  const blank = (): Draft => ({
    ...blankOutcome(said.pageLabel, 'new'),
    hero: null,
    player: null,
    trigger: blankTrigger('reached'),
  });
  let draft = blank();
  const player = (): Seat | null => {
    const seat = draft.player ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const hero = heroField(ctx, {
    key: 'recipe.joins.hero',
    label: said.hero,
    banner: said.banner,
    group: said.heroGroup,
    read: () => draft.hero,
    put: (next) => {
      draft.hero = next;
    },
  });
  const seat = seatField(ctx, 'recipe.joins.player', said.player, player, (next) => {
    draft.player = next;
  });
  const trigger = triggerFields(ctx, {
    key: 'recipe.joins.trigger',
    recipe: own.names.joins,
    draft: () => draft.trigger,
    seats: { player, other: () => null },
    except: ['start'],
  });
  const after = outcomeFields(ctx, {
    key: 'recipe.joins',
    recipe: own.names.joins,
    draft: () => draft,
    parts: { next: true, page: { label: said.page, optional: true } },
    seat: player,
  });
  const root = element('div', 'editor-recipe__fields');
  root.append(hero.element, seat.element, trigger.element, after.element);
  return {
    players: true,
    element: root,
    show() {
      for (const control of [hero, seat, trigger, after]) control.show();
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing: () => [
      ...(hero.choice() === null ? [said.parts.hero] : []),
      ...(player() === null ? [said.parts.player] : []),
      ...trigger.missing(),
      ...after.missing(),
    ],
    write() {
      const group = hero.choice();
      const to = player();
      const when = trigger.trigger();
      const outcome = after.outcome();
      if (group === null || to === null || when === null || outcome === null)
        throw new Error('rules: the joins recipe misses a field');
      return takeOver(
        ctx.model,
        ctx.scope.subMap,
        {
          taken: { kind: 'people', group },
          player: to,
          trigger: when,
          after: { next: outcome.next, page: outcome.page },
        },
        { folder: own.names.joins, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => trigger.places(),
    reset() {
      draft = blank();
    },
  };
}
