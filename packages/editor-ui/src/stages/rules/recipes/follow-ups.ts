import { followUp, type Trigger } from '@open-northland/editor/rules';
import { element } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import type { PlaceMark, RouteMark } from '../../../marks/layer.js';
import type { FormControl, RecipeContext } from './fields/form.js';
import { computerSeat, humanSeat } from './fields/seats.js';
import { type HeroDraft, heroField } from './hero.js';
import { blankOutcome, formHeading, type OutcomeDraft, type OutcomeParts, outcomeFields } from './outcome.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

/** What a recipe of one event and what follows it asks before the outcome. */
interface EventFields extends FormControl {
  missing(): readonly string[];
  trigger(): Trigger | null;
  places(): readonly (PlaceMark | RouteMark)[];
}

/**
 * The form of a recipe of one event and what follows it (`followUp`): the event's own fields, then the
 * outcome's `parts`, of which the author sets at least one. The draft keeps the event's and the
 * outcome's fields for the session.
 */
function followUpForm(
  ctx: RecipeContext,
  options: {
    /** The recipe, which keys its fields. */
    readonly id: 'defeated' | 'message' | 'killed';
    readonly name: string;
    readonly rule: string;
    readonly pageLabel: string;
    readonly parts: OutcomeParts;
    readonly event: (draft: () => OutcomeDraft & { trigger: TriggerDraft; hero: HeroDraft }) => EventFields;
    readonly kind: Trigger['kind'];
    readonly page?: 'new';
  },
): RecipeView {
  const own = ctx.words.rules.recipes;
  const blank = () => ({
    ...blankOutcome(options.pageLabel, options.page),
    trigger: blankTrigger(options.kind),
    hero: null,
  });
  let draft = blank();
  const event = options.event(() => draft);
  const after = outcomeFields(ctx, {
    key: `recipe.${options.id}`,
    recipe: options.name,
    draft: () => draft,
    parts: options.parts,
    seat: () => humanSeat(ctx.scope),
  });
  const root = element('div', 'editor-recipe__fields');
  root.append(event.element, formHeading(own.outcome.title), after.element);
  return {
    players: true,
    element: root,
    show() {
      event.show();
      after.show();
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing: () => [
      ...event.missing(),
      ...after.missing(),
      ...(after.does() ? [] : [own.outcome.parts.something]),
    ],
    write() {
      const trigger = event.trigger();
      const outcome = after.outcome();
      if (trigger === null || outcome === null) throw new Error(`rules: ${options.name} misses a field`);
      return followUp(
        ctx.model,
        ctx.scope.subMap,
        { trigger, after: outcome },
        { folder: options.name, rule: options.rule, page: options.pageLabel },
      );
    },
    places: () => [...event.places(), ...after.places()],
    reset() {
      draft = blank();
    },
  };
}

/** The shared trigger fields set to `kind`, without the choice of kind. */
function fixedTrigger(ctx: RecipeContext, key: string, name: string, draft: () => { trigger: TriggerDraft }) {
  const player = () => humanSeat(ctx.scope);
  return triggerFields(ctx, {
    key,
    recipe: name,
    draft: () => draft().trigger,
    seats: { player, other: () => computerSeat(ctx.scope, player()) },
    chooser: false,
  });
}

/** „Gracz pokonany”: which seat, then what is revealed, the next objective and a page. */
export function createDefeatedForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.defeated;
  return followUpForm(ctx, {
    id: 'defeated',
    name: own.names.defeated,
    rule: said.rule,
    pageLabel: said.pageLabel,
    kind: 'defeated',
    parts: { reveal: true, next: true, page: { label: said.page, optional: true } },
    event: (draft) => fixedTrigger(ctx, 'recipe.defeated.trigger', own.names.defeated, draft),
  });
}

/** „Wiadomość po czasie”: after how long, which page, and the next objective. */
export function createMessageForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.message;
  return followUpForm(ctx, {
    id: 'message',
    name: own.names.message,
    rule: said.rule,
    pageLabel: said.pageLabel,
    kind: 'time',
    page: 'new',
    parts: { next: true, page: { label: said.page, optional: false } },
    event: (draft) => fixedTrigger(ctx, 'recipe.message.trigger', own.names.message, draft),
  });
}

/** „Zabij grupę”: which group or character, then the next objective and a page. */
export function createKilledForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.killed;
  return followUpForm(ctx, {
    id: 'killed',
    name: own.names.killed,
    rule: said.rule,
    pageLabel: said.pageLabel,
    kind: 'died',
    parts: { next: true, page: { label: said.page, optional: true } },
    event: (draft) => {
      const hero = heroField(ctx, {
        key: 'recipe.killed.group',
        label: said.group,
        banner: said.banner,
        group: said.newGroup,
        read: () => draft().hero,
        put: (next) => {
          draft().hero = next;
        },
      });
      return {
        element: hero.element,
        show: hero.show,
        missing: () => (hero.choice() === null ? [said.parts.group] : []),
        trigger() {
          const people = hero.choice();
          return people === null ? null : { kind: 'died', people };
        },
        places: () => [],
      };
    },
  });
}
