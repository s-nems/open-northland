import type { Seat } from '@open-northland/data/map-format';
import {
  type Ask,
  blankGoal,
  objectiveWithReward,
  type PlaceChoice,
  slotPick,
} from '@open-northland/editor/rules';
import { element, setHidden } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import {
  choiceField,
  contentEntries,
  type FormControl,
  humanSeat,
  liveChoice,
  numberField,
  type PageDraft,
  pageChoice,
  pageField,
  pageGone,
  pageWaits,
  placeField,
  placeMark,
  type RecipeContext,
  seated,
  seatField,
  textField,
} from './fields.js';
import { blankReward, type RewardDraft, rewardFields, tribeOf } from './reward.js';
import type { RecipeView } from './view.js';

/** Editor design value: an objective that counts asks for fifty to start with. */
const DEFAULT_AMOUNT = 50;
/** A count a condition waits for starts at one (RULES.md section 3 "Amount 0"). */
const LEAST_AMOUNT = 1;
const ASKS = ['goods', 'reach', 'build', 'people'] as const;

interface Draft {
  player: Seat | null;
  text: string;
  ask: Ask['kind'];
  amount: number;
  good: string | null;
  house: string | null;
  area: PlaceChoice<'area'> | null;
  reward: RewardDraft;
  page: PageDraft;
  title: string;
  body: string;
}

/** „Cel z nagrodą” (RULES.md section 5, recipe 4): whose objective, its text, what is asked, the
 *  reward, and a page once it is met. */
export function createObjectiveForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.objective;
  const most = slotPick({ list: 'conditions', line: blankGoal('Population') }, 'amount');
  const max = most.kind === 'number' ? most.max : LEAST_AMOUNT;
  const blank = (): Draft => ({
    player: null,
    text: '',
    ask: 'goods',
    amount: DEFAULT_AMOUNT,
    good: null,
    house: null,
    area: null,
    reward: blankReward(),
    page: 'none',
    title: said.pageLabel,
    body: '',
  });
  let draft = blank();
  const player = (): Seat | null => {
    const seat = draft.player ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const good = () => draft.good;
  const house = () => draft.house;
  const seat = seatField(ctx, 'recipe.objective.player', said.player, player, (next) => {
    draft.player = next;
  });
  const text = textField(
    ctx,
    'recipe.objective.text',
    formatMessage(said.text, { language: ctx.languageTag }),
    () => draft.text,
    (typed) => {
      draft.text = typed;
    },
  );
  const ask = choiceField(
    ctx,
    'recipe.objective.ask',
    said.ask,
    () => ASKS.map((id) => ({ id, label: said.asks[id] })),
    () => draft.ask,
    (id) => {
      draft.ask = ASKS.find((each) => each === id) ?? draft.ask;
    },
  );
  const amount = numberField(ctx, {
    key: 'recipe.objective.amount',
    label: said.amount,
    read: () => draft.amount,
    write: (value) => {
      draft.amount = value;
    },
    min: LEAST_AMOUNT,
    max,
  });
  const goodField = choiceField(
    ctx,
    'recipe.objective.good',
    said.good,
    () => contentEntries(ctx.choices.goods),
    () => good() ?? '',
    (slug) => {
      draft.good = slug;
    },
  );
  const houseField = choiceField(
    ctx,
    'recipe.objective.house',
    said.house,
    () => contentEntries(ctx.choices.buildings),
    () => house() ?? '',
    (slug) => {
      draft.house = slug;
    },
  );
  const area = placeField(ctx, {
    key: 'recipe.objective.area',
    label: said.area,
    kind: 'area',
    recipe: own.names.objective,
    proposed: said.areaProposed,
    read: () => draft.area,
    write: (choice) => {
      draft.area = choice;
    },
  });
  const reward = rewardFields(ctx, own.names.objective, () => draft.reward);
  const page = pageField(ctx, {
    key: 'recipe.objective.page',
    label: said.page,
    optional: true,
    read: () => draft,
    write: (next) => {
      draft.page = next;
    },
    title: (typed) => {
      draft.title = typed;
    },
    body: (typed) => {
      draft.body = typed;
    },
  });
  const asks = element('div', 'editor-addon__grid');
  asks.append(seat.element, ask.element, amount.element, goodField.element, houseField.element, area.element);
  const rewardTitle = element('h4', 'on-section');
  rewardTitle.textContent = own.reward.title;
  const root = element('div', 'editor-recipe__fields');
  root.append(text.element, asks, rewardTitle, reward.element, page.element);
  const shows: Readonly<Record<'amount' | 'good' | 'house' | 'area', readonly Ask['kind'][]>> = {
    amount: ['goods', 'build', 'people'],
    good: ['goods'],
    house: ['build'],
    area: ['goods', 'reach'],
  };
  const parts: Readonly<Record<keyof typeof shows, FormControl>> = {
    amount,
    good: goodField,
    house: houseField,
    area,
  };

  /** The part of what is asked still to set. */
  function askGap(): string {
    if (draft.ask === 'goods' && good() === null) return said.parts.good;
    if (draft.ask === 'build' && house() === null) return said.parts.house;
    return said.parts.area;
  }

  /** What the draft asks, or null while a part of it is missing. */
  function asked(): Ask | null {
    const where = liveChoice(ctx, draft.area);
    switch (draft.ask) {
      case 'goods': {
        const slug = good();
        return slug === null || where === null
          ? null
          : { kind: 'goods', good: slug, amount: draft.amount, area: where };
      }
      case 'reach':
        return where === null ? null : { kind: 'reach', area: where };
      case 'build': {
        const slug = house();
        return slug === null ? null : { kind: 'build', houseType: slug, amount: draft.amount };
      }
      case 'people':
        return { kind: 'people', amount: draft.amount };
    }
  }

  return {
    players: true,
    element: root,
    show() {
      seat.show();
      text.show();
      ask.show();
      for (const [name, control] of Object.entries(parts) as [keyof typeof parts, FormControl][]) {
        const shown = shows[name].includes(draft.ask);
        setHidden(control.element, !shown);
        if (shown) control.show();
      }
      reward.show();
      page.show();
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const missing: string[] = [];
      if (player() === null) missing.push(said.parts.player);
      if (draft.text.trim() === '') missing.push(said.parts.text);
      if (asked() === null) missing.push(askGap());
      missing.push(...reward.missing());
      if (pageGone(ctx, draft)) missing.push(own.field.page);
      else if (pageWaits(draft)) missing.push(said.parts.body);
      return missing;
    },
    write() {
      const seatOf = player();
      const what = asked();
      const given = reward.reward(tribeOf(ctx, seatOf));
      if (seatOf === null || what === null || given === null)
        throw new Error('rules: the objective recipe misses a field');
      return objectiveWithReward(
        ctx.model,
        ctx.scope.subMap,
        { player: seatOf, text: draft.text, ask: what, reward: given, page: pageChoice(draft) },
        { folder: own.names.objective, rule: said.rule, page: said.pageLabel },
      );
    },
    places: () => [
      ...(shows.area.includes(draft.ask) ? [placeMark(ctx, draft.area, said.areaProposed)] : []).flatMap(
        (mark) => (mark === null ? [] : [mark]),
      ),
      ...reward.places(),
    ],
    reset() {
      draft = blank();
    },
  };
}
