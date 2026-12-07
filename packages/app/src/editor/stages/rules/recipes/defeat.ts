import type { Seat } from '@open-northland/data';
import { playsAsMultiplayer } from '@open-northland/editor/players';
import { defeatOnDeath, endsByLastStanding } from '@open-northland/editor/rules';
import { element } from '../../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import type { RecipeContext } from './fields/form.js';
import { type PageDraft, pageChoice, pageField, pageGone, pageWaits } from './fields/page.js';
import { humanSeat, seated, seatField } from './fields/seats.js';
import { type HeroDraft, heroField } from './hero.js';
import type { RecipeView } from './view.js';

interface Draft {
  hero: HeroDraft;
  loser: Seat | null;
  page: PageDraft;
  title: string;
  body: string;
}

/** „Porażka po śmierci postaci”: the character, who loses, the page. */
export function createDefeatForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.defeat;
  const blank = (): Draft => ({ hero: null, loser: null, page: 'new', title: said.pageLabel, body: '' });
  let draft = blank();
  const hero = heroField(ctx, {
    key: 'recipe.defeat.hero',
    label: said.hero,
    banner: said.banner,
    group: said.heroGroup,
    read: () => draft.hero,
    put: (next) => {
      draft.hero = next;
    },
    picked: (unit) => {
      if (draft.loser === null && unit.seat !== 'wild' && seated(ctx.scope, unit.seat))
        draft.loser = unit.seat;
    },
  });
  const loser = seatField(
    ctx,
    'recipe.defeat.loser',
    said.loser,
    () => draft.loser ?? humanSeat(ctx.scope),
    (seat) => {
      draft.loser = seat;
    },
  );
  const page = pageField(ctx, {
    key: 'recipe.defeat.page',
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
  // On a map listed for multiplayer the defeat changes how the whole room's match ends.
  const lobby = element('div', 'editor-recipe__lobby');
  const root = element('div', 'editor-recipe__fields');
  root.append(hero.element, loser.element, page.element, lobby);
  const loserSeat = (): Seat | null => {
    const seat = draft.loser ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };

  return {
    players: true,
    element: root,
    show() {
      hero.show();
      loser.show();
      page.show();
      const { script } = ctx.scope;
      const room = playsAsMultiplayer(ctx.model.meta, ctx.scope.subMap);
      lobby.replaceChildren(
        ...(room && endsByLastStanding(script) ? [noteLine(said.lobbyLastStanding)] : []),
        ...(room ? [noteLine(own.field.lobbyDisable)] : []),
      );
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (hero.choice() === null) parts.push(said.parts.hero);
      if (loserSeat() === null) parts.push(said.parts.loser);
      if (pageGone(ctx, draft)) parts.push(own.field.page);
      else if (pageWaits(draft)) parts.push(said.parts.body);
      return parts;
    },
    write() {
      const group = hero.choice();
      const seat = loserSeat();
      if (group === null || seat === null) throw new Error('rules: the defeat recipe misses a field');
      return defeatOnDeath(
        ctx.model,
        ctx.scope.subMap,
        { hero: group, loser: seat, page: pageChoice(draft) },
        { folder: own.names.defeat, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => [],
    reset() {
      draft = blank();
    },
  };
}
