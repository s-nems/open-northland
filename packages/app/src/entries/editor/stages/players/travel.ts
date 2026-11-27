import type { Seat } from '@open-northland/data/map-format';
import type { CatalogueText } from '@open-northland/editor/model';
import { PLAYER_STEPS, type PlayerStep } from '@open-northland/editor/players';
import { ADD_OFFER_KEY } from '../../units/offers.js';
import { lineKey } from '../rules/opened/line-view.js';
import { ADD_BAN_KEY } from './bans.js';
import { FLAG_KEYS } from './detail.js';
import { BOTH_KEY, lockKey } from './grid.js';
import { ADD_PAPER_KEY } from './papers.js';
import { SWITCH_CONTROL_KEYS } from './plan/switches.js';
import { COLOURS_KEY, ORE_KEY } from './room.js';
import type { RowControl } from './seat-row.js';
import { START_KEYS } from './start-block.js';

/** Where an undo or redo of a Players step shows: the tab and the control to focus. */
export type TravelTarget =
  | { readonly tab: 'roster'; readonly seat: Seat; readonly row: RowControl }
  | { readonly tab: 'roster'; readonly seat: Seat; readonly key: string }
  | { readonly tab: 'roster'; readonly list: true }
  | { readonly tab: 'teams'; readonly team: Seat }
  | { readonly tab: 'teams'; readonly from: Seat; readonly to: Seat; readonly key?: string }
  | { readonly tab: 'room'; readonly key: string }
  | { readonly tab: 'plan'; readonly seat: Seat; readonly key: string };

/** The control of the plan that each step of its form changed. */
const PLAN_FORM_STEPS: Readonly<Partial<Record<PlayerStep, string>>> = {
  planSwitch: SWITCH_CONTROL_KEYS.allDisabled,
  planPeople: `${SWITCH_CONTROL_KEYS.people}.count`,
  planPost: SWITCH_CONTROL_KEYS.post,
};
/** The plan's list each step of a row changed. */
const PLAN_ROW_STEPS: Readonly<Partial<Record<PlayerStep, 'conditions' | 'actions'>>> = {
  conditionAdd: 'conditions',
  condition: 'conditions',
  conditionRemove: 'conditions',
  conditionMove: 'conditions',
  taskAdd: 'actions',
  task: 'actions',
  taskRemove: 'actions',
  taskMove: 'actions',
};

/** The step each key of the catalogue names. */
const STEP_PREFIX = 'players.steps.';
const STEPS: ReadonlySet<string> = new Set(PLAYER_STEPS);
const isPlayerStep = (name: string): name is PlayerStep => STEPS.has(name);

/** The control of a seat's row that each row step changed. */
const ROW_STEPS: Readonly<Partial<Record<PlayerStep, RowControl>>> = {
  addPlayer: 'name',
  colour: 'colour',
  name: 'name',
  tribe: 'tribe',
  control: 'control',
  deleteSeat: 'number',
};
/** The control of a seat's detail that each detail step changed. */
const DETAIL_STEPS: Readonly<Partial<Record<PlayerStep, string>>> = {
  neverDies: FLAG_KEYS.neverDies,
  hideInMenu: FLAG_KEYS.hideInMenu,
  paper: ADD_PAPER_KEY,
  ban: ADD_BAN_KEY,
  unban: ADD_BAN_KEY,
  start: START_KEYS.place,
  moveStart: START_KEYS.place,
  kit: START_KEYS.kit,
  people: START_KEYS.people,
  stock: START_KEYS.stock,
  buildings: START_KEYS.buildings,
  copyStart: START_KEYS.copy,
  offer: ADD_OFFER_KEY,
};

/**
 * Where the step `step` shows (UI.md "Undo": undo and redo open the stage and focus what changed), read
 * from the step's own name and the seats it names: a seat's row or detail, the players' list for
 * players added or taken away, a seat's team select on the tab `tab` shows when that is the roster
 * and otherwise on „Drużyny i stosunki”, a pair of the grid with the control the step changed, a room
 * setting, or a control or line of a seat's computer plan. `seats` are the seats the map holds after
 * the step. Null for another stage's step.
 */
export function travelTarget(
  step: CatalogueText,
  seats: ReadonlySet<Seat>,
  tab: 'roster' | 'teams' | 'room',
): TravelTarget | null {
  if (!step.key.startsWith(STEP_PREFIX)) return null;
  const name = step.key.slice(STEP_PREFIX.length);
  if (!isPlayerStep(name)) return null;
  const number = (param: string): Seat => Number(step.params[param]);
  const seat = number('seat');
  const form = PLAN_FORM_STEPS[name];
  const rowList = PLAN_ROW_STEPS[name];
  if (form !== undefined || rowList !== undefined) {
    if (!seats.has(seat)) return { tab: 'roster', list: true };
    const key = form ?? lineKey(rowList ?? 'conditions', number('number') - 1, 'line');
    return { tab: 'plan', seat, key };
  }
  const row = ROW_STEPS[name];
  const detail = DETAIL_STEPS[name];
  if (name === 'addPlayers' || ((row !== undefined || detail !== undefined) && !seats.has(seat)))
    return { tab: 'roster', list: true };
  if (row !== undefined) return { tab: 'roster', seat, row };
  if (detail !== undefined) return { tab: 'roster', seat, key: detail };
  switch (name) {
    case 'team':
      return tab === 'roster' ? { tab, seat, row: 'team' } : { tab: 'teams', team: seat };
    case 'stance':
      return { tab: 'teams', from: number('from'), to: number('to') };
    case 'bothWays':
      return { tab: 'teams', from: number('a'), to: number('b'), key: BOTH_KEY };
    case 'lock':
      return { tab: 'teams', from: number('a'), to: number('b'), key: lockKey(String(step.params.kind)) };
    case 'oreYield':
      return { tab: 'room', key: ORE_KEY };
    case 'fixedColours':
      return { tab: 'room', key: COLOURS_KEY };
    default:
      return null;
  }
}
