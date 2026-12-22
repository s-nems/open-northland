import { playsAsMultiplayer } from '@open-northland/editor/players';
import type { PageChoice } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import type { PageId } from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import { noteLine } from '../../../../controls/note.js';
import { shownMapText } from '../../../../shell/map-text.js';
import { choiceField, type FormControl, type RecipeContext, textField } from './form.js';

/** What a page field holds: a page the map has, a new page, or none where the field allows none. */
export type PageDraft = { readonly held: PageId } | 'new' | 'none';

/** The page fields of a recipe's draft: the page, and the title and text of a new one. */
export interface PageFields {
  page: PageDraft;
  title: string;
  body: string;
}

/** Whether the draft's page is one the map no longer holds. */
function pageGone(ctx: RecipeContext, draft: Pick<PageFields, 'page'>): boolean {
  const { page } = draft;
  return typeof page !== 'string' && !ctx.scope.briefing.pages.some((each) => each.id === page.held);
}

/** The page of a draft: a page the map holds, a new page with its title and text, or none where
 *  `optional`. */
export function pageField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly optional: boolean;
    readonly draft: () => PageFields;
  },
): FormControl {
  const own = ctx.words.rules.recipes.field;
  const { draft } = options;
  const NEW = 'new';
  const NONE = 'none';
  const select = choiceField(
    ctx,
    options.key,
    options.label,
    () => [
      ...(options.optional ? [{ id: NONE, label: own.noPage }] : []),
      { id: NEW, label: own.newPage },
      ...ctx.scope.briefing.pages.map((page) => ({ id: page.id, label: shownMapText(page.label) })),
    ],
    () => {
      const { page } = draft();
      if (pageGone(ctx, { page })) return '';
      return typeof page === 'string' ? page : page.held;
    },
    (id) => {
      const page = ctx.scope.briefing.pages.find((each) => each.id === id);
      draft().page = page !== undefined ? { held: page.id } : id === NONE ? 'none' : 'new';
    },
  );
  const language = { language: ctx.languageTag };
  const title = textField(
    ctx,
    `${options.key}.title`,
    formatMessage(own.pageTitle, language),
    () => draft().title,
    (text) => {
      draft().title = text;
    },
  );
  const body = textField(
    ctx,
    `${options.key}.body`,
    formatMessage(own.pageBody, language),
    () => draft().body,
    (text) => {
      draft().body = text;
    },
    true,
  );
  const note = noteLine(own.pagesNote);
  // In a room every player's mission window opens on the page.
  const room = noteLine(own.lobbyPage);
  const holder = element('div', 'editor-recipe__page');
  holder.append(select.element, title.element, body.element, note, room);
  return {
    element: holder,
    show() {
      select.show();
      setHidden(room, !playsAsMultiplayer(ctx.model.meta, ctx.scope.subMap) || draft().page === 'none');
      const fresh = draft().page === 'new';
      setHidden(title.element, !fresh);
      setHidden(body.element, !fresh);
      setHidden(note, !fresh);
      if (fresh) {
        title.show();
        body.show();
      }
    },
  };
}

/** The page choice a page draft writes, or null for none. */
export function pageChoice(draft: Readonly<PageFields>): PageChoice | null {
  const { page } = draft;
  if (page === 'none') return null;
  if (page === 'new') return { title: draft.title, body: draft.body };
  return page;
}

/** What the page of a draft still lacks: a page the map no longer holds, or the text of a new one,
 *  which `body` names. */
export function pageGaps(ctx: RecipeContext, draft: Readonly<PageFields>, body: string): readonly string[] {
  if (pageGone(ctx, draft)) return [ctx.words.rules.recipes.field.page];
  return draft.page === 'new' && draft.body.trim() === '' ? [body] : [];
}
