import { MISSION_SPAWN_HUMANS } from '@open-northland/data';
import type { Seat } from '@open-northland/data/map-format';
import { blankResult, type PlaceChoice, type Reward, slotPick } from '@open-northland/editor/rules';
import { element, setHidden } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { noteLine } from '../listing.js';
import {
  choiceField,
  contentEntries,
  type FormControl,
  liveChoice,
  numberField,
  placeField,
  placeMark,
  type RecipeContext,
} from './fields.js';

/** Editor design value: a reward of goods or men starts at twenty. */
const DEFAULT_AMOUNT = 20;
/** A reward gives at least one good or man. */
const LEAST_AMOUNT = 1;

/** What the author set for a reward, kept for the session; each kind reads its own fields. */
export interface RewardDraft {
  kind: Reward['kind'];
  amount: number;
  good: string | null;
  job: string | null;
  house: string | null;
  point: PlaceChoice<'point'> | null;
  area: PlaceChoice<'area'> | null;
}

export function blankReward(): RewardDraft {
  return {
    kind: 'goods',
    amount: DEFAULT_AMOUNT,
    good: null,
    job: null,
    house: null,
    point: null,
    area: null,
  };
}

/** The reward fields of a recipe's form, and what they make of the draft. */
export interface RewardFields extends FormControl {
  /** The parts of the reward still to set. */
  missing(): readonly string[];
  /** The reward the draft holds for a seat of `tribe`; null while a part is missing. */
  reward(tribe: string | null): Reward | null;
  places(): readonly PlaceMark[];
}

/**
 * The reward of „Cel z nagrodą” and „Sklep” (RULES.md section 5): goods into the warehouses, men at a
 * point, the unlock of a building, or a revealed area, each with its own fields. A good, a trade and a
 * building start unchosen: no first entry of a list is a sensible reward.
 */
export function rewardFields(ctx: RecipeContext, recipe: string, draft: () => RewardDraft): RewardFields {
  const said = ctx.words.rules.recipes.reward;
  const { choices } = ctx;
  const most = slotPick({ list: 'actions', line: blankResult('AddGoodsToAnyStock') }, 'amount');
  const max = most.kind === 'number' ? most.max : LEAST_AMOUNT;
  const good = () => draft().good;
  const job = () => draft().job;
  const house = () => draft().house;
  const kind = choiceField(
    ctx,
    'recipe.reward.kind',
    said.title,
    () => (['goods', 'units', 'unlock', 'reveal'] as const).map((id) => ({ id, label: said.kinds[id] })),
    () => draft().kind,
    (id) => {
      const next = (['goods', 'units', 'unlock', 'reveal'] as const).find((each) => each === id);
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
  const goodField = choiceField(
    ctx,
    'recipe.reward.good',
    said.good,
    () => contentEntries(choices.goods),
    () => good() ?? '',
    (slug) => {
      draft().good = slug;
    },
  );
  const jobField = choiceField(
    ctx,
    'recipe.reward.job',
    said.job,
    () => contentEntries(choices.jobs),
    () => job() ?? '',
    (slug) => {
      draft().job = slug;
    },
  );
  const houseField = choiceField(
    ctx,
    'recipe.reward.house',
    said.house,
    () => contentEntries(choices.buildings),
    () => house() ?? '',
    (slug) => {
      draft().house = slug;
    },
  );
  const point = placeField(ctx, {
    key: 'recipe.reward.point',
    label: said.point,
    kind: 'point',
    recipe,
    proposed: said.pointProposed,
    read: () => draft().point,
    write: (choice) => {
      draft().point = choice;
    },
  });
  const area = placeField(ctx, {
    key: 'recipe.reward.area',
    label: said.area,
    kind: 'area',
    recipe,
    proposed: said.areaProposed,
    read: () => draft().area,
    write: (choice) => {
      draft().area = choice;
    },
  });
  const grid = element('div', 'editor-addon__grid');
  grid.append(
    kind.element,
    amount.element,
    men.element,
    goodField.element,
    jobField.element,
    houseField.element,
    point.element,
    area.element,
  );
  const shows = {
    amount: ['goods'],
    men: ['units'],
    good: ['goods'],
    job: ['units'],
    house: ['unlock'],
    point: ['units'],
    area: ['reveal'],
  } as const;
  const parts = { amount, men, good: goodField, job: jobField, house: houseField, point, area };
  return {
    element: grid,
    show() {
      kind.show();
      for (const [name, control] of Object.entries(parts) as [keyof typeof parts, FormControl][]) {
        const shown = (shows[name] as readonly string[]).includes(draft().kind);
        setHidden(control.element, !shown);
        if (shown) control.show();
      }
    },
    missing() {
      const { kind: chosen } = draft();
      if (chosen === 'units' && liveChoice(ctx, draft().point) === null) return [said.parts.point];
      if (chosen === 'reveal' && liveChoice(ctx, draft().area) === null) return [said.parts.area];
      const content: Readonly<Record<Reward['kind'], string | null>> = {
        goods: good(),
        units: job(),
        unlock: house(),
        reveal: '',
      };
      return content[chosen] === null ? [said.parts.what] : [];
    },
    reward(tribe) {
      const { kind: chosen, amount: count } = draft();
      const at = liveChoice(ctx, draft().point);
      const where = liveChoice(ctx, draft().area);
      switch (chosen) {
        case 'goods': {
          const slug = good();
          return slug === null ? null : { kind: 'goods', good: slug, amount: count };
        }
        case 'units': {
          const slug = job();
          return slug === null || at === null || tribe === null
            ? null
            : { kind: 'units', tribe, job: slug, amount: Math.min(count, MISSION_SPAWN_HUMANS), point: at };
        }
        case 'unlock': {
          const slug = house();
          return slug === null || tribe === null ? null : { kind: 'unlock', tribe, houseType: slug };
        }
        case 'reveal':
          return where === null ? null : { kind: 'reveal', area: where };
      }
    },
    places() {
      const { kind: chosen, point: at, area: where } = draft();
      const mark =
        chosen === 'units'
          ? placeMark(ctx, at, said.pointProposed)
          : chosen === 'reveal'
            ? placeMark(ctx, where, said.areaProposed)
            : null;
      return mark === null ? [] : [mark];
    },
  };
}

/** The tribe of seat `seat`, which a reward of men or an unlock is of. */
export const tribeOf = (ctx: RecipeContext, seat: Seat | null): string | null =>
  seat === null ? null : (ctx.reading.names.seatTribe(seat) ?? null);
