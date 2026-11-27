import type { Place, RuleId, Seat } from '@open-northland/data/map-format';
import { nextObjective, type PlaceChoice, reachPlace } from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { noteLine } from '../listing.js';
import { placeWhere } from '../slots/entries.js';
import {
  humanSeat,
  liveChoice,
  liveRule,
  type PageDraft,
  pageChoice,
  pageField,
  pageGone,
  pageWaits,
  placeField,
  placeMark,
  type RecipeContext,
  type RuleRefusal,
  ruleField,
  seated,
  seatField,
  switchField,
} from './fields.js';
import { type RevealDraft, revealFields } from './reveal.js';
import { liveReacher, type ReacherDraft, reacherField } from './trigger.js';
import type { RecipeView } from './view.js';

interface Draft {
  who: ReacherDraft;
  area: PlaceChoice<'area'> | null;
  reveal: boolean;
  revealTo: Seat | null;
  revealed: RevealDraft;
  next: boolean;
  rule: RuleId | null;
  page: PageDraft;
  title: string;
  body: string;
}

/** „Dotrzyj do miejsca” (RULES.md section 5, recipe 6): whose units, the area, and what happens once they
 *  are there: a reveal, the next objective, a page. */
export function createReachForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.reach;
  const blank = (): Draft => ({
    who: null,
    area: null,
    reveal: false,
    revealTo: null,
    revealed: { whole: false, area: null },
    next: false,
    rule: null,
    page: 'none',
    title: said.pageLabel,
    body: '',
  });
  let draft = blank();
  const who = (): ReacherDraft => {
    const seat = humanSeat(ctx.scope);
    return draft.who ?? (seat === null ? null : { seat });
  };
  const revealTo = (): Seat | null => {
    const reaching = who();
    const seat =
      draft.revealTo ?? (reaching !== null && 'seat' in reaching ? reaching.seat : humanSeat(ctx.scope));
    return seated(ctx.scope, seat) ? seat : null;
  };
  const reacher = reacherField(ctx, 'recipe.reach.who', said.who, who, (next) => {
    draft.who = next;
  });
  const area = placeField(ctx, {
    key: 'recipe.reach.area',
    label: said.area,
    kind: 'area',
    recipe: own.names.reach,
    proposed: said.areaProposed,
    read: () => draft.area,
    write: (choice) => {
      draft.area = choice;
    },
  });
  const reveal = switchField(
    ctx,
    'recipe.reach.reveal',
    said.reveal,
    () => draft.reveal,
    (on) => {
      draft.reveal = on;
    },
  );
  const to = seatField(ctx, 'recipe.reach.revealTo', said.revealTo, revealTo, (seat) => {
    draft.revealTo = seat;
  });
  const revealed = revealFields(ctx, {
    key: 'recipe.reach.revealed',
    recipe: own.names.reach,
    draft: () => draft.revealed,
  });
  const next = switchField(
    ctx,
    'recipe.reach.next',
    said.next,
    () => draft.next,
    (on) => {
      draft.next = on;
    },
  );
  /** The next objective is a rule off at the start with a text in the mission objectives. */
  const objective: RuleRefusal = (held) =>
    nextObjective(held) ? null : held.active ? said.onAtStart : said.noGoal;
  const rule = ruleField(ctx, {
    key: 'recipe.reach.rule',
    label: said.rule,
    read: () => draft.rule,
    put: (id) => {
      draft.rule = id;
    },
    refusal: objective,
  });
  const nextNote = noteLine(said.nextNote);
  const page = pageField(ctx, {
    key: 'recipe.reach.page',
    label: said.page,
    optional: true,
    read: () => draft,
    write: (choice) => {
      draft.page = choice;
    },
    title: (text) => {
      draft.title = text;
    },
    body: (text) => {
      draft.body = text;
    },
  });
  const where = element('div', 'editor-addon__grid');
  where.append(reacher.element, area.element);
  const heading = element('h4', 'on-section');
  write(heading, said.actions);
  const revealing = element('div', 'editor-addon__grid');
  revealing.append(reveal.element, to.element);
  const nexting = element('div', 'editor-addon__grid');
  nexting.append(next.element, rule.element);
  const root = element('div', 'editor-recipe__fields');
  root.append(where, heading, revealing, revealed.element, nexting, nextNote, page.element);
  const does = (): boolean => draft.reveal || draft.next || draft.page !== 'none';
  const areaName = (place: Place): string =>
    place.label ?? placeWhere(place, { words: ctx.words.rules, reading: ctx.reading });

  return {
    players: true,
    element: root,
    show() {
      for (const control of [reacher, area, reveal, next, page]) control.show();
      for (const [shown, controls] of [
        [draft.reveal, [to, revealed]],
        [draft.next, [rule]],
      ] as const) {
        for (const control of controls) {
          setHidden(control.element, !shown);
          if (shown) control.show();
        }
      }
      setHidden(nextNote, !draft.next);
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (liveReacher(ctx, who()) === null) parts.push(said.parts.who);
      if (liveChoice(ctx, draft.area) === null) parts.push(said.parts.area);
      if (!does()) parts.push(said.parts.actions);
      if (draft.reveal && (revealTo() === null || revealed.value() === null)) parts.push(said.parts.reveal);
      if (draft.next && liveRule(ctx, draft.rule, objective) === null) parts.push(said.parts.next);
      if (pageGone(ctx, draft)) parts.push(own.field.page);
      else if (pageWaits(draft)) parts.push(said.parts.body);
      return parts;
    },
    write() {
      const reaching = liveReacher(ctx, who());
      const target = liveChoice(ctx, draft.area);
      const seat = revealTo();
      const shownArea = revealed.value();
      const nextRule = draft.next ? liveRule(ctx, draft.rule, objective) : null;
      if (reaching === null || target === null || (draft.reveal && (seat === null || shownArea === null)))
        throw new Error('rules: the reach recipe misses a field');
      return reachPlace(
        ctx.model,
        ctx.scope.subMap,
        {
          who: reaching,
          area: target,
          page: pageChoice(draft),
          reveal:
            draft.reveal && seat !== null && shownArea !== null ? { player: seat, area: shownArea } : null,
          next: nextRule,
        },
        {
          folder: own.names.reach,
          rule: (place) => formatMessage(said.ruleName, { name: areaName(place) }),
          page: said.pageLabel,
        },
      );
    },
    places: () => [
      ...[placeMark(ctx, draft.area, said.areaProposed)].flatMap((mark) => (mark === null ? [] : [mark])),
      ...(draft.reveal ? revealed.places() : []),
    ],
    reset() {
      draft = blank();
    },
  };
}
