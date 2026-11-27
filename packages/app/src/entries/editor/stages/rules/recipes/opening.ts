import { openingBriefing } from '@open-northland/editor/rules';
import { element, setTip } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import {
  type PageDraft,
  pageChoice,
  pageField,
  pageGone,
  pageWaits,
  type RecipeContext,
  textField,
} from './fields.js';
import type { RecipeView } from './view.js';

interface Draft {
  page: PageDraft;
  title: string;
  body: string;
  objective: string;
}

/** „Odprawa na start” (RULES.md section 5, recipe 1): the page, new or the map's, and the main objective. */
export function createOpeningForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const blank = (): Draft => ({ page: 'new', title: own.names.opening, body: '', objective: '' });
  let draft = blank();
  const page = pageField(ctx, {
    key: 'recipe.opening.page',
    label: own.opening.page,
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
    formatMessage(own.opening.objective, { language: ctx.languageTag }),
    () => draft.objective,
    (text) => {
      draft.objective = text;
    },
  );
  setTip(objective.input, own.opening.objectiveTip);
  const root = element('div', 'editor-recipe__fields');
  root.append(page.element, objective.element);
  return {
    players: false,
    element: root,
    show() {
      page.show();
      objective.show();
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing: () =>
      pageGone(ctx, draft) ? [own.field.page] : pageWaits(draft) ? [own.opening.parts.body] : [],
    write() {
      const shown = pageChoice(draft) ?? { title: draft.title, body: draft.body };
      return openingBriefing(
        ctx.model,
        ctx.scope.subMap,
        { page: shown, objective: draft.objective },
        { folder: own.names.opening, rule: own.opening.rule, page: own.opening.pageLabel },
      );
    },
    places: () => [],
    reset() {
      draft = blank();
    },
  };
}
