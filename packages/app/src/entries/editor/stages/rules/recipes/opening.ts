import { openingBriefing } from '@open-northland/editor/rules';
import { element, setTip } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { type RecipeContext, textField } from './fields/form.js';
import { pageChoice, pageField, pageGone, pageWaits } from './fields/page.js';
import { humanSeat } from './fields/seats.js';
import { blankOutcome, formHeading, type OutcomeDraft, outcomeFields } from './outcome.js';
import type { RecipeView } from './view.js';

interface Draft extends OutcomeDraft {
  objective: string;
}

/** „Odprawa na start”: the page, new or the map's, the main objective, an area revealed and the first
 *  objective switched on. */
export function createOpeningForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.opening;
  const blank = (): Draft => ({ ...blankOutcome(own.names.opening, 'new'), objective: '' });
  let draft = blank();
  const page = pageField(ctx, {
    key: 'recipe.opening.page',
    label: said.page,
    optional: false,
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
  const objective = textField(
    ctx,
    'recipe.opening.objective',
    formatMessage(said.objective, { language: ctx.languageTag }),
    () => draft.objective,
    (text) => {
      draft.objective = text;
    },
  );
  setTip(objective.input, said.objectiveTip);
  const after = outcomeFields(ctx, {
    key: 'recipe.opening',
    recipe: own.names.opening,
    draft: () => draft,
    parts: { reveal: true, next: true },
    seat: () => humanSeat(ctx.scope),
    nextLabel: said.first,
  });
  const root = element('div', 'editor-recipe__fields');
  root.append(page.element, objective.element, formHeading(said.atStart), after.element);
  return {
    players: false,
    element: root,
    show() {
      page.show();
      objective.show();
      after.show();
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing: () => [
      ...(pageGone(ctx, draft) ? [own.field.page] : pageWaits(draft) ? [said.parts.body] : []),
      ...after.missing(),
    ],
    write() {
      const shown = pageChoice(draft) ?? { title: draft.title, body: draft.body };
      const outcome = after.outcome();
      if (outcome === null) throw new Error('rules: the opening recipe misses a field');
      return openingBriefing(
        ctx.model,
        ctx.scope.subMap,
        { page: shown, objective: draft.objective, after: { reveal: outcome.reveal, next: outcome.next } },
        { folder: own.names.opening, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => after.places(),
    reset() {
      draft = blank();
    },
  };
}
