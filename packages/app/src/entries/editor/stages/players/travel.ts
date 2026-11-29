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
import { type RowControl, rowKey } from './seat-row.js';
import { START_KEYS } from './start-block.js';

/** Where an undo or redo of a Players step shows: a control of a player's detail, the list, a control of
 *  „Cała mapa”, or a control or line of a player's computer plan. */
export type TravelTarget =
  | { readonly at: 'seat'; readonly seat: Seat; readonly key: string }
  | { readonly at: 'list' }
  | { readonly at: 'map'; readonly team: Seat }
  | { readonly at: 'map'; readonly from: Seat; readonly to: Seat; readonly key?: string }
  | { readonly at: 'map'; readonly key: string }
  | { readonly at: 'plan'; readonly seat: Seat; readonly key: string };

/** The control of the plan that each step of its form changed. */
const PLAN_FORM_STEPS: Readonly<Partial<Record<PlayerStep, string>>> = {
  planSwitch: SWITCH_CONTROL_KEYS.plays,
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

/** The control of a seat that each step of who it is changed; a deleted seat's is its row of the list. */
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
 * Where the step `step` shows (undo and redo open the stage and focus what changed), read from the
 * step's own name and the seats it names: a control of a seat's detail, the list for players added or
 * taken away, a seat's team select in its detail while the detail shows that seat (`shown`) and
 * otherwise in the list of teams, a pair of the relations with the control the step changed, a room
 * setting, or a control or line of a seat's computer plan. `seats` are the seats the map holds after
 * the step. Null for another stage's step.
 */
export function travelTarget(
  step: CatalogueText,
  seats: ReadonlySet<Seat>,
  shown: Seat | null,
): TravelTarget | null {
  if (!step.key.startsWith(STEP_PREFIX)) return null;
  const name = step.key.slice(STEP_PREFIX.length);
  if (!isPlayerStep(name)) return null;
  const number = (param: string): Seat => Number(step.params[param]);
  const seat = number('seat');
  const form = PLAN_FORM_STEPS[name];
  const rowList = PLAN_ROW_STEPS[name];
  if (form !== undefined || rowList !== undefined) {
    if (!seats.has(seat)) return { at: 'list' };
    const key = form ?? lineKey(rowList ?? 'conditions', number('number') - 1, 'line');
    return { at: 'plan', seat, key };
  }
  const row = ROW_STEPS[name];
  const detail = DETAIL_STEPS[name];
  if (name === 'addPlayers' || ((row !== undefined || detail !== undefined) && !seats.has(seat)))
    return { at: 'list' };
  if (row !== undefined) return { at: 'seat', seat, key: rowKey(seat, row) };
  if (detail !== undefined) return { at: 'seat', seat, key: detail };
  switch (name) {
    case 'team':
      return shown === seat ? { at: 'seat', seat, key: rowKey(seat, 'team') } : { at: 'map', team: seat };
    case 'stance':
      return { at: 'map', from: number('from'), to: number('to') };
    case 'bothWays':
      return { at: 'map', from: number('a'), to: number('b'), key: BOTH_KEY };
    case 'lock':
      return { at: 'map', from: number('a'), to: number('b'), key: lockKey(String(step.params.kind)) };
    case 'oreYield':
      return { at: 'map', key: ORE_KEY };
    case 'fixedColours':
      return { at: 'map', key: COLOURS_KEY };
    default:
      return null;
  }
}
