import type { Seat } from '@open-northland/data/map-format';
import {
  attackWaves,
  blankGoal,
  blankResult,
  MAX_WAVES,
  type PlaceChoice,
  type SlotPick,
  slotPick,
  type Troop,
} from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import {
  type AmountRow,
  amountRows,
  choiceField,
  computerSeat,
  contentEntries,
  humanSeat,
  numberField,
  placeField,
  placeMark,
  type RecipeContext,
  seated,
  seatField,
} from './fields.js';
import type { RecipeView } from './view.js';

/** Editor design values: a new wave brings eight men of the first soldiers' trade, the first wave
 *  comes after ten minutes of play and the next every ten minutes, and a set number is three waves. */
const DEFAULT_MEN = 8;
const SECONDS_PER_MINUTE = 60;
const DEFAULT_WAVE_MINUTES = 10;
const DEFAULT_WAVES = 3;
/** The fewest waves a set number holds, and the fewest men of a profession a wave brings. */
const FIRST_WAVE = 1;
const LEAST_MEN = 1;
/** A wave waits at least one second: at 0 a repeating wave would come at every check. */
const LEAST_SECONDS = 1;
const ENDLESS = 'endless';
const COUNTED = 'counted';

interface Draft {
  attacker: Seat | null;
  tribe: string | null;
  troops: AmountRow[];
  spawn: PlaceChoice<'point'> | null;
  target: PlaceChoice<'point'> | null;
  endless: boolean;
  waves: number;
  first: number;
  interval: number;
}

/** „Fale ataków” (RULES.md section 5, recipe 3): who attacks with which men, from where to where, when
 *  and how often. It opens with „Jak ma atakować wróg?”, whose other two answers write nothing here. */
export function createWavesForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.waves;
  const minutes = DEFAULT_WAVE_MINUTES * SECONDS_PER_MINUTE;
  const blank = (): Draft => {
    const job = ctx.choices.soldiers[0]?.slug;
    return {
      attacker: null,
      tribe: null,
      troops: job === undefined ? [] : [{ slug: job, amount: DEFAULT_MEN }],
      spawn: null,
      target: null,
      endless: true,
      waves: DEFAULT_WAVES,
      first: minutes,
      interval: minutes,
    };
  };
  let draft = blank();
  const attacker = (): Seat | null => {
    const seat = draft.attacker ?? computerSeat(ctx.model, humanSeat(ctx.model));
    return seated(ctx.model, seat) ? seat : null;
  };
  const tribe = (): string | null => {
    const seat = attacker();
    return draft.tribe ?? (seat === null ? null : (ctx.reading.names.seatTribe(seat) ?? null));
  };
  const men = {
    min: LEAST_MEN,
    max: largest(slotPick({ list: 'actions', line: blankResult('SetHumanX') }, 'amount')),
  };
  const longest = largest(slotPick({ list: 'conditions', line: blankGoal('TimeGone') }, 'seconds'));

  const question = element('div', 'editor-recipe__question');
  const answer = (lead: string, text: string) => {
    const line = element('p', '');
    const bold = element('b', '');
    write(bold, lead);
    line.append(bold, ' ', text);
    return line;
  };
  const heading = element('b', '');
  write(heading, said.question);
  question.append(
    heading,
    answer(said.byItself, said.byItselfText),
    answer(said.timed, said.timedText),
    answer(said.siege, said.siegeText),
  );

  const attackerField = seatField(ctx, 'recipe.waves.attacker', said.attacker, attacker, (seat) => {
    draft.attacker = seat;
    draft.tribe = null;
  });
  const tribeField = choiceField(
    ctx,
    'recipe.waves.tribe',
    said.tribe,
    () => contentEntries(ctx.choices.tribes),
    () => tribe() ?? '',
    (slug) => {
      draft.tribe = slug;
    },
  );
  const troops = amountRows(ctx, {
    key: 'recipe.waves.troop',
    caption: said.troops,
    add: said.addTroop,
    remove: said.removeTroop,
    amount: said.amount,
    choices: () => ctx.choices.soldiers,
    rows: () => draft.troops,
    bounds: men,
    fresh: DEFAULT_MEN,
    most: ctx.choices.soldiers.length,
  });
  const spawn = placeField(ctx, {
    key: 'recipe.waves.spawn',
    label: said.spawn,
    kind: 'point',
    recipe: own.names.waves,
    proposed: said.spawnProposed,
    read: () => draft.spawn,
    write: (choice) => {
      draft.spawn = choice;
    },
  });
  const target = placeField(ctx, {
    key: 'recipe.waves.target',
    label: said.target,
    kind: 'point',
    recipe: own.names.waves,
    proposed: said.targetProposed,
    read: () => draft.target,
    write: (choice) => {
      draft.target = choice;
    },
  });
  const count = choiceField(
    ctx,
    'recipe.waves.count',
    said.count,
    () => [
      { id: ENDLESS, label: said.endless },
      { id: COUNTED, label: said.numbered },
    ],
    () => (draft.endless ? ENDLESS : COUNTED),
    (id) => {
      draft.endless = id === ENDLESS;
    },
  );
  const waves = numberField(ctx, {
    key: 'recipe.waves.waves',
    label: formatMessage(said.waves, { max: MAX_WAVES }),
    read: () => draft.waves,
    write: (value) => {
      draft.waves = value;
    },
    min: FIRST_WAVE,
    max: MAX_WAVES,
  });
  const first = numberField(ctx, {
    key: 'recipe.waves.first',
    label: said.first,
    read: () => draft.first,
    write: (value) => {
      draft.first = value;
    },
    min: LEAST_SECONDS,
    max: longest,
    clock: true,
  });
  const interval = numberField(ctx, {
    key: 'recipe.waves.interval',
    label: said.next,
    read: () => draft.interval,
    write: (value) => {
      draft.interval = value;
    },
    min: LEAST_SECONDS,
    max: longest,
    clock: true,
  });
  const intervalLabel = interval.element.querySelector('.editor-addon__label');
  const grid = element('div', 'editor-addon__grid');
  grid.append(
    attackerField.element,
    tribeField.element,
    spawn.element,
    target.element,
    count.element,
    waves.element,
    first.element,
    interval.element,
  );
  const root = element('div', 'editor-recipe__fields');
  root.append(question, grid, troops.element);

  return {
    players: true,
    element: root,
    show() {
      for (const control of [attackerField, tribeField, spawn, target, count, waves, first, interval, troops])
        control.show();
      setHidden(waves.element, draft.endless);
      if (intervalLabel !== null) write(intervalLabel, draft.endless ? said.every : said.next);
    },
    focus: () => grid.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (attacker() === null || tribe() === null) parts.push(said.parts.attacker);
      if (draft.troops.length === 0) parts.push(said.parts.troops);
      if (draft.spawn === null) parts.push(said.parts.spawn);
      if (draft.target === null) parts.push(said.parts.target);
      return parts;
    },
    write() {
      const seat = attacker();
      const kind = tribe();
      const { spawn: from, target: to } = draft;
      if (seat === null || kind === null || from === null || to === null)
        throw new Error('rules: the attack waves recipe misses a field');
      return attackWaves(
        ctx.model,
        {
          attacker: seat,
          tribe: kind,
          troops: draft.troops.map(({ slug, amount }): Troop => ({ job: slug, amount })),
          spawn: from,
          target: to,
          group: { label: said.group, members: [] },
          // Endless waves that come first at their interval need no lead.
          first: draft.endless && draft.first === draft.interval ? draft.interval : draft.first,
          interval: draft.interval,
          waves: draft.endless ? 'endless' : draft.waves,
        },
        {
          folder: own.names.waves,
          wave: said.wave,
          first: said.firstWave,
          numbered: (n) => formatMessage(said.numberedWave, { n }),
        },
      );
    },
    places: () =>
      [
        placeMark(ctx, draft.spawn, said.spawnProposed),
        placeMark(ctx, draft.target, said.targetProposed),
      ].flatMap((mark) => (mark === null ? [] : [mark])),
    reset() {
      draft = blank();
    },
  };
}

/** The most a pick of a number or a time takes. */
function largest(pick: SlotPick): number {
  if (pick.kind === 'number' || pick.kind === 'time') return pick.max;
  throw new Error('rules: a wave counts men and times with numbers');
}
