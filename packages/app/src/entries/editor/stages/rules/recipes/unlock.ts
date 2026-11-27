import type { Seat } from '@open-northland/data/map-format';
import { type Unlockable, unlock } from '@open-northland/editor/rules';
import { element, setHidden } from '../../../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { noteLine } from '../listing.js';
import {
  choiceField,
  contentEntries,
  type FormControl,
  humanSeat,
  type PageDraft,
  pageChoice,
  pageField,
  pageGone,
  pageWaits,
  type RecipeContext,
  seated,
  seatField,
} from './fields.js';
import { tribeOf } from './reward.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

const KINDS = ['house', 'job', 'good'] as const;

interface Draft {
  player: Seat | null;
  tribe: string | null;
  kind: Unlockable['kind'];
  house: string | null;
  job: string | null;
  good: string | null;
  trigger: TriggerDraft;
  page: PageDraft;
  title: string;
  body: string;
}

/** „Odblokuj budynek, zawód lub wyrób” (RULES.md section 5, recipe 10): the seat, the tribe, what is
 *  unlocked, when, and a page. What is banned from the start is the Players stage's. */
export function createUnlockForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.unlock;
  const blank = (): Draft => ({
    player: null,
    tribe: null,
    kind: 'house',
    house: null,
    job: null,
    good: null,
    trigger: blankTrigger('time'),
    page: 'none',
    title: said.pageLabel,
    body: '',
  });
  let draft = blank();
  const player = (): Seat | null => {
    const seat = draft.player ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const tribe = (): string | null => draft.tribe ?? tribeOf(ctx, player());
  const seat = seatField(ctx, 'recipe.unlock.player', said.player, player, (next) => {
    draft.player = next;
    draft.tribe = null;
  });
  const tribeField = choiceField(
    ctx,
    'recipe.unlock.tribe',
    said.tribe,
    () => contentEntries(ctx.choices.tribes),
    () => tribe() ?? '',
    (slug) => {
      draft.tribe = slug;
    },
  );
  const kind = choiceField(
    ctx,
    'recipe.unlock.kind',
    said.what,
    () => KINDS.map((id) => ({ id, label: said.kinds[id] })),
    () => draft.kind,
    (id) => {
      draft.kind = KINDS.find((each) => each === id) ?? draft.kind;
    },
  );
  const content = (key: 'house' | 'job' | 'good', list: () => ReturnType<typeof contentEntries>) =>
    choiceField(
      ctx,
      `recipe.unlock.${key}`,
      said[key],
      list,
      () => draft[key] ?? '',
      (slug) => {
        draft[key] = slug;
      },
    );
  const parts: Readonly<Record<Unlockable['kind'], FormControl>> = {
    house: content('house', () => contentEntries(ctx.choices.buildings)),
    job: content('job', () => contentEntries(ctx.choices.jobs)),
    good: content('good', () => contentEntries(ctx.choices.goods)),
  };
  const trigger = triggerFields(ctx, {
    key: 'recipe.unlock.trigger',
    recipe: own.names.unlock,
    kinds: ['time', 'rule', 'reached'],
    draft: () => draft.trigger,
    seats: { player, other: () => null },
  });
  const page = pageField(ctx, {
    key: 'recipe.unlock.page',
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
  const grid = element('div', 'editor-addon__grid');
  grid.append(
    seat.element,
    tribeField.element,
    kind.element,
    parts.house.element,
    parts.job.element,
    parts.good.element,
  );
  const root = element('div', 'editor-recipe__fields');
  root.append(grid, noteLine(said.banned), trigger.element, page.element);

  /** What the draft unlocks, or null while it has no choice. */
  function thing(): Unlockable | null {
    switch (draft.kind) {
      case 'house':
        return draft.house === null ? null : { kind: 'house', houseType: draft.house };
      case 'job':
        return draft.job === null ? null : { kind: 'job', job: draft.job };
      case 'good':
        return draft.good === null ? null : { kind: 'good', good: draft.good };
    }
  }

  return {
    players: true,
    element: root,
    show() {
      for (const control of [seat, tribeField, kind, trigger, page]) control.show();
      for (const id of KINDS) {
        setHidden(parts[id].element, id !== draft.kind);
        if (id === draft.kind) parts[id].show();
      }
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const missing: string[] = [];
      if (player() === null || tribe() === null) missing.push(said.parts.player);
      if (thing() === null) missing.push(said.parts.what);
      missing.push(...trigger.missing());
      if (pageGone(ctx, draft)) missing.push(own.field.page);
      else if (pageWaits(draft)) missing.push(said.parts.body);
      return missing;
    },
    write() {
      const seatOf = player();
      const kindOf = tribe();
      const unlocked = thing();
      const when = trigger.trigger();
      if (seatOf === null || kindOf === null || unlocked === null || when === null)
        throw new Error('rules: the unlock recipe misses a field');
      return unlock(
        ctx.model,
        ctx.scope.subMap,
        { player: seatOf, tribe: kindOf, thing: unlocked, trigger: when, page: pageChoice(draft) },
        { folder: own.names.unlock, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => trigger.places(),
    reset() {
      draft = blank();
    },
  };
}
