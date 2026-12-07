import { playsAsMultiplayer } from '@open-northland/editor/players';
import type { PageChoice } from '@open-northland/editor/rules';
import type { PageId } from '@open-northland/map-format';
import { element, setHidden } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { noteLine } from '../../../../controls/note.js';
import { shownMapText } from '../../../../shell/map-text.js';
import { choiceField, type FormControl, type RecipeContext, textField } from './form.js';

/** What a page field holds: a page the map has, a new page, or none where the field allows none. */
export type PageDraft = { readonly held: PageId } | 'new' | 'none';

/** Whether the draft's page is one the map no longer holds. */
export function pageGone(ctx: RecipeContext, draft: { readonly page: PageDraft }): boolean {
  const { page } = draft;
  return typeof page !== 'string' && !ctx.scope.briefing.pages.some((each) => each.id === page.held);
}

/** A page field: a page the map holds, a new page with its title and text, or none where `optional`. */
export function pageField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly optional: boolean;
    readonly read: () => { readonly page: PageDraft; readonly title: string; readonly body: string };
    readonly write: (page: PageDraft) => void;
    readonly title: (text: string) => void;
    readonly body: (text: string) => void;
  },
): FormControl {
  const own = ctx.words.rules.recipes.field;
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
      const draft = options.read();
      const { page } = draft;
      if (pageGone(ctx, draft)) return '';
      return typeof page === 'string' ? page : page.held;
    },
    (id) => {
      const page = ctx.scope.briefing.pages.find((each) => each.id === id);
      options.write(page !== undefined ? { held: page.id } : id === NONE ? 'none' : 'new');
    },
  );
  const language = { language: ctx.languageTag };
  const title = textField(
    ctx,
    `${options.key}.title`,
    formatMessage(own.pageTitle, language),
    () => options.read().title,
    options.title,
  );
  const body = textField(
    ctx,
    `${options.key}.body`,
    formatMessage(own.pageBody, language),
    () => options.read().body,
    options.body,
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
      setHidden(
        room,
        !playsAsMultiplayer(ctx.model.meta, ctx.scope.subMap) || options.read().page === 'none',
      );
      const fresh = options.read().page === 'new';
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
export function pageChoice(draft: {
  readonly page: PageDraft;
  readonly title: string;
  readonly body: string;
}): PageChoice | null {
  const { page } = draft;
  if (page === 'none') return null;
  if (page === 'new') return { title: draft.title, body: draft.body };
  return page;
}

/** Whether a page draft still needs its text: a new page without a body. */
export const pageWaits = (draft: { readonly page: PageDraft; readonly body: string }): boolean =>
  draft.page === 'new' && draft.body.trim() === '';
