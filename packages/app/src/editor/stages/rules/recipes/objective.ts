import type { Seat } from '@open-northland/data';
import { type Ask, blankGoal, objective, type PlaceChoice, slotPick } from '@open-northland/editor/rules';
import { element, setHidden } from '../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import {
  choiceField,
  contentEntries,
  type FormControl,
  numberField,
  type RecipeContext,
  textField,
} from './fields/form.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import { computerSeat, humanSeat, seated, seatField } from './fields/seats.js';
import { blankOutcome, formHeading, type OutcomeDraft, outcomeFields } from './outcome.js';
import { blankReward, type RewardDraft, rewardFields, tribeOf } from './reward.js';
import { blankTrigger, type TriggerDraft, triggerFields } from './trigger.js';
import type { RecipeView } from './view.js';

/** Editor design value: an objective that counts asks for fifty to start with. */
const DEFAULT_AMOUNT = 50;
/** A count a condition waits for starts at one. */
const LEAST_AMOUNT = 1;
/** What an objective may ask, in the order the form lists it, and those the shared trigger fields set. */
const ASKS = ['goods', 'reached', 'build', 'people', 'tribute', 'defeated', 'met', 'died'] as const;
const TRIGGER_ASKS = ['reached', 'tribute', 'defeated', 'met', 'died'] as const;
type AskKind = (typeof ASKS)[number];
const FROM_START = 'start';
const LATER = 'later';

interface Draft extends OutcomeDraft {
  player: Seat | null;
  text: string;
  active: boolean;
  ask: AskKind;
  amount: number;
  good: string | null;
  house: string | null;
  area: PlaceChoice<'area'> | null;
  asked: TriggerDraft;
  reward: RewardDraft;
}

const asksTrigger = (kind: AskKind): kind is (typeof TRIGGER_ASKS)[number] =>
  TRIGGER_ASKS.some((each) => each === kind);

/** „Cel do wykonania”: whose objective, its text in the mission objectives, from when it waits, what is
 *  asked, the reward, the next objective and a page once it is met. */
export function createObjectiveForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.objective;
  const most = slotPick({ list: 'conditions', line: blankGoal('inhabitantCount') }, 'count');
  const max = most.kind === 'number' ? most.max : LEAST_AMOUNT;
  const blank = (): Draft => ({
    ...blankOutcome(said.pageLabel),
    player: null,
    text: '',
    active: true,
    ask: 'goods',
    amount: DEFAULT_AMOUNT,
    good: null,
    house: null,
    area: null,
    asked: blankTrigger('reached'),
    reward: blankReward(true),
  });
  let draft = blank();
  const player = (): Seat | null => {
    const seat = draft.player ?? humanSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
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
  const start = choiceField(
    ctx,
    'recipe.objective.start',
    said.start,
    () => [
      { id: FROM_START, label: said.starts.start },
      { id: LATER, label: said.starts.later },
    ],
    () => (draft.active ? FROM_START : LATER),
    (id) => {
      draft.active = id === FROM_START;
    },
  );
  const ask = choiceField(
    ctx,
    'recipe.objective.ask',
    said.ask,
    () => ASKS.map((id) => ({ id, label: said.asks[id] })),
    () => draft.ask,
    (id) => {
      const next = ASKS.find((each) => each === id) ?? draft.ask;
      draft.ask = next;
      if (asksTrigger(next)) draft.asked.kind = next;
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
    () => draft.good ?? '',
    (slug) => {
      draft.good = slug;
    },
  );
  const houseField = choiceField(
    ctx,
    'recipe.objective.house',
    said.house,
    () => contentEntries(ctx.choices.buildings),
    () => draft.house ?? '',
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
  const asked = triggerFields(ctx, {
    key: 'recipe.objective.asked',
    recipe: own.names.objective,
    draft: () => draft.asked,
    seats: { player, other: () => computerSeat(ctx.scope, player()) },
    chooser: false,
  });
  const reward = rewardFields(ctx, {
    recipe: own.names.objective,
    draft: () => draft.reward,
    optional: true,
    player,
    other: () => computerSeat(ctx.scope, player()),
  });
  const after = outcomeFields(ctx, {
    key: 'recipe.objective',
    recipe: own.names.objective,
    draft: () => draft,
    parts: { next: true, page: { label: said.page, optional: true } },
    seat: player,
  });
  const asks = element('div', 'editor-addon__grid');
  asks.append(
    seat.element,
    start.element,
    ask.element,
    amount.element,
    goodField.element,
    houseField.element,
    area.element,
  );
  const root = element('div', 'editor-recipe__fields');
  root.append(
    text.element,
    asks,
    asked.element,
    formHeading(own.reward.title),
    reward.element,
    formHeading(said.after),
    after.element,
  );
  const shows: Readonly<Record<'amount' | 'good' | 'house' | 'area', readonly AskKind[]>> = {
    amount: ['goods', 'build', 'people'],
    good: ['goods'],
    house: ['build'],
    area: ['goods'],
  };
  const parts: Readonly<Record<keyof typeof shows, FormControl>> = {
    amount,
    good: goodField,
    house: houseField,
    area,
  };

  /** What the draft asks, or null while a part of it is missing. */
  function held(): Ask | null {
    switch (draft.ask) {
      case 'goods': {
        const where = liveChoice(ctx, draft.area);
        return draft.good === null || where === null
          ? null
          : { kind: 'goods', good: draft.good, amount: draft.amount, area: where };
      }
      case 'build':
        return draft.house === null ? null : { kind: 'build', houseType: draft.house, amount: draft.amount };
      case 'people':
        return { kind: 'people', amount: draft.amount };
      default: {
        const trigger = asked.trigger();
        return trigger !== null && trigger.kind === draft.ask ? (trigger as Ask) : null;
      }
    }
  }
  /** The parts of what is asked still to set. */
  function askGaps(): readonly string[] {
    if (asksTrigger(draft.ask)) return asked.missing();
    const gaps: string[] = [];
    if (draft.ask === 'goods' && draft.good === null) gaps.push(said.parts.good);
    if (draft.ask === 'goods' && liveChoice(ctx, draft.area) === null) gaps.push(said.parts.area);
    if (draft.ask === 'build' && draft.house === null) gaps.push(said.parts.house);
    return gaps;
  }

  return {
    players: true,
    element: root,
    show() {
      for (const control of [seat, text, start, ask, reward, after]) control.show();
      for (const [name, control] of Object.entries(parts) as [keyof typeof parts, FormControl][]) {
        const shown = shows[name].includes(draft.ask);
        setHidden(control.element, !shown);
        if (shown) control.show();
      }
      const { ask: asking } = draft;
      setHidden(asked.element, !asksTrigger(asking));
      if (asksTrigger(asking)) {
        draft.asked.kind = asking;
        asked.show();
      }
    },
    focus: () => root.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const missing: string[] = [];
      if (player() === null) missing.push(said.parts.player);
      missing.push(...askGaps(), ...reward.missing(), ...after.missing());
      const listed = draft.text.trim() !== '';
      if (!listed && draft.reward.kind === 'none' && !after.does()) missing.push(said.parts.something);
      return missing;
    },
    write() {
      const seatOf = player();
      const what = held();
      const outcome = after.outcome();
      if (seatOf === null || what === null || outcome === null)
        throw new Error('rules: the objective recipe misses a field');
      return objective(
        ctx.model,
        ctx.scope.subMap,
        {
          player: seatOf,
          text: draft.text,
          active: draft.active,
          ask: what,
          reward: reward.reward(tribeOf(ctx, seatOf)),
          after: { next: outcome.next, page: outcome.page },
        },
        { folder: own.names.objective, rule: said.rule, page: said.pageLabel },
        ctx.reading.names.people,
      );
    },
    places: () => [
      ...(draft.ask === 'goods' ? [placeMark(ctx, draft.area, said.areaProposed)] : []).flatMap((mark) =>
        mark === null ? [] : [mark],
      ),
      ...(asksTrigger(draft.ask) ? asked.places() : []),
      ...reward.places(),
    ],
    reset() {
      draft = blank();
    },
  };
}
