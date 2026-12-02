import { MISSION_SPAWN_HUMANS } from '@open-northland/data';
import type { Seat } from '@open-northland/data/map-format';
import {
  blankResult,
  type PlaceChoice,
  type Reward,
  slotPick,
  type Unlockable,
} from '@open-northland/editor/rules';
import { element, setHidden } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { noteLine } from '../listing.js';
import {
  choiceField,
  contentEntries,
  type FormControl,
  numberField,
  type RecipeContext,
} from './fields/form.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import { seated, seatField } from './fields/seats.js';
import { type RevealDraft, revealFields } from './outcome.js';

/** Editor design value: a reward of goods or men starts at twenty. */
const DEFAULT_AMOUNT = 20;
/** A reward gives at least one good or man. */
const LEAST_AMOUNT = 1;
/** What an unlock opens, in the order the form lists it. */
const UNLOCKS = ['house', 'job', 'good'] as const;
/** The attitudes a reward offers: peace or an alliance. */
const STANCES = ['neutral', 'friend'] as const;
/** The reward kinds in the order the form lists them, `none` for an optional reward left out. */
const KINDS = ['goods', 'units', 'vehicle', 'unlock', 'reveal', 'attitude'] as const;
export type RewardKind = (typeof KINDS)[number];
const NONE = 'none';

/** What the author set for a reward, kept for the session; each kind reads its own fields. */
export interface RewardDraft {
  kind: RewardKind | typeof NONE;
  amount: number;
  good: string | null;
  job: string | null;
  vehicle: string | null;
  unlock: Unlockable['kind'];
  house: string | null;
  unlockJob: string | null;
  unlockGood: string | null;
  point: PlaceChoice<'point'> | null;
  reveal: RevealDraft;
  other: Seat | null;
  stance: (typeof STANCES)[number];
}

/** A reward of goods to start with, or none where the reward is optional. */
export function blankReward(optional = false): RewardDraft {
  return {
    kind: optional ? NONE : 'goods',
    amount: DEFAULT_AMOUNT,
    good: null,
    job: null,
    vehicle: null,
    unlock: 'house',
    house: null,
    unlockJob: null,
    unlockGood: null,
    point: null,
    reveal: { whole: false, area: null },
    other: null,
    stance: 'neutral',
  };
}

/** The reward fields of a recipe's form, and what they make of the draft. */
export interface RewardFields extends FormControl {
  /** The parts of the reward still to set. */
  missing(): readonly string[];
  /** The reward the draft holds for a seat of `tribe`; null while a part is missing, and for none
   *  where the reward is optional. */
  reward(tribe: string | null): Reward | null;
  places(): readonly PlaceMark[];
}

/**
 * The reward of a recipe: goods into the warehouses, men or a vehicle at a point, the unlock of a
 * building, a profession or a product, a revealed area or the whole map, or peace or an alliance with
 * another seat, both ways; or none where `optional`. A good, a trade and a building start unchosen: no
 * first entry of a list is a sensible reward. Where `at` gives the point men and vehicles appear at,
 * the form asks for none.
 */
export function rewardFields(
  ctx: RecipeContext,
  options: {
    readonly recipe: string;
    readonly draft: () => RewardDraft;
    readonly optional?: boolean;
    /** The seat that gets the reward. */
    readonly player: () => Seat | null;
    /** The seat an attitude is with while the author leaves it. */
    readonly other?: () => Seat | null;
    readonly at?: () => PlaceChoice<'point'> | null;
    /** The kinds the recipe offers; every kind by default. */
    readonly kinds?: readonly RewardKind[];
  },
): RewardFields {
  const said = ctx.words.rules.recipes.reward;
  const { choices } = ctx;
  const { draft } = options;
  const most = slotPick({ list: 'actions', line: blankResult('addGoodsToStock') }, 'amount');
  const max = most.kind === 'number' ? most.max : LEAST_AMOUNT;
  const offered = options.kinds ?? KINDS;
  const kinds: readonly (RewardKind | typeof NONE)[] =
    options.optional === true ? [NONE, ...offered] : offered;
  const other = (): Seat | null => {
    const seat = draft().other ?? options.other?.() ?? null;
    return seated(ctx.scope, seat) ? seat : null;
  };
  const point = (): PlaceChoice<'point'> | null =>
    options.at === undefined ? liveChoice(ctx, draft().point) : options.at();
  const content = (
    key: string,
    label: string,
    list: () => ReturnType<typeof contentEntries>,
    read: () => string | null,
    put: (slug: string) => void,
  ) => choiceField(ctx, `recipe.reward.${key}`, label, list, () => read() ?? '', put);
  const kind = choiceField(
    ctx,
    'recipe.reward.kind',
    said.title,
    () => kinds.map((id) => ({ id, label: said.kinds[id] })),
    () => draft().kind,
    (id) => {
      const next = kinds.find((each) => each === id);
      if (next !== undefined) draft().kind = next;
    },
  );
  const amount = numberField(ctx, {
    key: 'recipe.reward.amount',
    label: said.amount,
    read: () => draft().amount,
    write: (value) => {
      draft().amount = value;
    },
    min: LEAST_AMOUNT,
    max,
  });
  const men = numberField(ctx, {
    key: 'recipe.reward.men',
    label: said.amount,
    read: () => Math.min(draft().amount, MISSION_SPAWN_HUMANS),
    write: (value) => {
      draft().amount = value;
    },
    min: LEAST_AMOUNT,
    max: MISSION_SPAWN_HUMANS,
  });
  men.element.append(noteLine(formatMessage(said.menMost, { max: MISSION_SPAWN_HUMANS })));
  const unlock = choiceField(
    ctx,
    'recipe.reward.unlock',
    said.unlock,
    () => UNLOCKS.map((id) => ({ id, label: said.unlocks[id] })),
    () => draft().unlock,
    (id) => {
      draft().unlock = UNLOCKS.find((each) => each === id) ?? draft().unlock;
    },
  );
  const fields = {
    amount,
    men,
    good: content(
      'good',
      said.good,
      () => contentEntries(choices.goods),
      () => draft().good,
      (slug) => {
        draft().good = slug;
      },
    ),
    job: content(
      'job',
      said.job,
      () => contentEntries(choices.jobs),
      () => draft().job,
      (slug) => {
        draft().job = slug;
      },
    ),
    vehicle: content(
      'vehicle',
      said.vehicle,
      () => contentEntries(choices.vehicles),
      () => draft().vehicle,
      (slug) => {
        draft().vehicle = slug;
      },
    ),
    unlock,
    house: content(
      'house',
      said.house,
      () => contentEntries(choices.buildings),
      () => draft().house,
      (slug) => {
        draft().house = slug;
      },
    ),
    unlockJob: content(
      'unlockJob',
      said.unlockJob,
      () => contentEntries(choices.jobs),
      () => draft().unlockJob,
      (slug) => {
        draft().unlockJob = slug;
      },
    ),
    unlockGood: content(
      'unlockGood',
      said.unlockGood,
      () => contentEntries(choices.goods),
      () => draft().unlockGood,
      (slug) => {
        draft().unlockGood = slug;
      },
    ),
    point: placeField(ctx, {
      key: 'recipe.reward.point',
      label: said.point,
      kind: 'point',
      recipe: options.recipe,
      proposed: said.pointProposed,
      read: () => draft().point,
      write: (choice) => {
        draft().point = choice;
      },
    }),
    reveal: revealFields(ctx, {
      key: 'recipe.reward.reveal',
      recipe: options.recipe,
      draft: () => draft().reveal,
    }),
    other: seatField(ctx, 'recipe.reward.other', said.other, other, (seat) => {
      draft().other = seat;
    }),
    stance: choiceField(
      ctx,
      'recipe.reward.stance',
      said.stance,
      () => STANCES.map((id) => ({ id, label: said.stances[id] })),
      () => draft().stance,
      (id) => {
        draft().stance = STANCES.find((each) => each === id) ?? draft().stance;
      },
    ),
  };
  type Field = keyof typeof fields;
  const pointed = options.at === undefined ? (['point'] as const) : [];
  const shows = (): readonly Field[] => {
    switch (draft().kind) {
      case NONE:
        return [];
      case 'goods':
        return ['amount', 'good'];
      case 'units':
        return ['men', 'job', ...pointed];
      case 'vehicle':
        return ['vehicle', ...pointed];
      case 'unlock':
        return [
          'unlock',
          draft().unlock === 'house' ? 'house' : draft().unlock === 'job' ? 'unlockJob' : 'unlockGood',
        ];
      case 'reveal':
        return ['reveal'];
      case 'attitude':
        return ['other', 'stance'];
    }
  };
  const sameSeat = element('p', 'editor-fieldnote');
  sameSeat.textContent = said.sameSeat;
  const grid = element('div', 'editor-addon__grid');
  grid.append(kind.element, ...Object.values(fields).map((control) => control.element));
  const root = element('div', 'editor-recipe__fields');
  root.append(grid, sameSeat);
  const unlocked = (): Unlockable | null => {
    const { unlock: what, house, unlockJob, unlockGood } = draft();
    if (what === 'house') return house === null ? null : { kind: 'house', houseType: house };
    if (what === 'job') return unlockJob === null ? null : { kind: 'job', job: unlockJob };
    return unlockGood === null ? null : { kind: 'good', good: unlockGood };
  };
  /** The reward the draft holds for a seat of `tribe`. */
  function held(tribe: string | null): Reward | null {
    const { amount: count } = draft();
    const at = point();
    switch (draft().kind) {
      case NONE:
        return null;
      case 'goods': {
        const { good } = draft();
        return good === null ? null : { kind: 'goods', good, amount: count };
      }
      case 'units': {
        const { job } = draft();
        return job === null || at === null || tribe === null
          ? null
          : { kind: 'units', tribe, job, amount: Math.min(count, MISSION_SPAWN_HUMANS), point: at };
      }
      case 'vehicle': {
        const { vehicle } = draft();
        return vehicle === null || at === null || tribe === null
          ? null
          : { kind: 'vehicle', tribe, vehicleType: vehicle, point: at };
      }
      case 'unlock': {
        const thing = unlocked();
        return thing === null || tribe === null ? null : { kind: 'unlock', tribe, thing };
      }
      case 'reveal': {
        const area = fields.reveal.value();
        return area === null ? null : { kind: 'reveal', area };
      }
      case 'attitude': {
        const seat = other();
        return seat === null || seat === options.player()
          ? null
          : { kind: 'attitude', other: seat, stance: draft().stance };
      }
    }
  }
  return {
    element: root,
    show() {
      kind.show();
      const shown = shows();
      for (const [name, control] of Object.entries(fields) as [Field, FormControl][]) {
        const on = shown.includes(name);
        setHidden(control.element, !on);
        if (on) control.show();
      }
      setHidden(sameSeat, draft().kind !== 'attitude' || other() === null || other() !== options.player());
    },
    missing() {
      const { kind: chosen } = draft();
      if (chosen === NONE) return [];
      if ((chosen === 'units' || chosen === 'vehicle') && point() === null) return [said.parts.point];
      if (chosen === 'reveal') return fields.reveal.value() === null ? [said.parts.area] : [];
      if (chosen === 'attitude')
        return other() === null || other() === options.player() ? [said.parts.other] : [];
      const picked: Readonly<Record<Exclude<RewardKind, 'reveal' | 'attitude'>, unknown>> = {
        goods: draft().good,
        units: draft().job,
        vehicle: draft().vehicle,
        unlock: unlocked(),
      };
      return picked[chosen] === null ? [said.parts.what] : [];
    },
    reward: held,
    places() {
      const { kind: chosen } = draft();
      if (chosen === 'reveal') return fields.reveal.places();
      const mark =
        options.at === undefined && (chosen === 'units' || chosen === 'vehicle')
          ? placeMark(ctx, draft().point, said.pointProposed)
          : null;
      return mark === null ? [] : [mark];
    },
  };
}

/** The tribe of seat `seat`, which a reward of men or an unlock is of. */
export const tribeOf = (ctx: RecipeContext, seat: Seat | null): string | null =>
  seat === null ? null : (ctx.reading.names.seatTribe(seat) ?? null);
