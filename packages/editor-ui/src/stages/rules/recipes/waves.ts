import type { Seat } from '@open-northland/data';
import { MISSION_SPAWN_HUMANS } from '@open-northland/data';
import {
  attackWaves,
  blankGoal,
  MAX_WAVES,
  MIN_WAVE_SECONDS,
  type PlaceChoice,
  type SlotPick,
  slotPick,
  type Troop,
  type WavePace,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { element, setHidden, write } from '@open-northland/ui/parts/dom';
import { clockText } from '../../../controls/clock.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { armingControl } from './arming.js';
import { type AmountRow, amountRows } from './fields/amounts.js';
import {
  choiceField,
  contentEntries,
  type FormControl,
  numberField,
  type RecipeContext,
} from './fields/form.js';
import { liveChoice, placeField, placeMark, routeMark } from './fields/place.js';
import { armedComputerSeat, seated, seatField } from './fields/seats.js';
import type { RecipeView } from './view.js';

/** Editor design values: a profession added to a wave brings eight men, the first wave comes after ten
 *  minutes of play and the next every ten minutes, and a set number is three waves. */
const DEFAULT_MEN = 8;
const SECONDS_PER_MINUTE = 60;
const DEFAULT_WAVE_MINUTES = 10;
const DEFAULT_WAVES = 3;
/** The fewest waves a set number holds, and the fewest men of a profession a wave brings. */
const FIRST_WAVE = 1;
const LEAST_MEN = 1;
/** The first wave waits at least one second of play. */
const LEAST_SECONDS = 1;
const ENDLESS = 'endless';
const COUNTED = 'counted';
const MARCH = 'march';
const ROUTE = 'route';
const STAY = 'stay';
/** What a wave does once it appeared. */
type March = typeof MARCH | typeof ROUTE | typeof STAY;
const MARCHES: readonly March[] = [MARCH, ROUTE, STAY];
const PACES = ['time', 'died'] as const;

interface Draft {
  attacker: Seat | null;
  tribe: string | null;
  troops: AmountRow[];
  /** The goods each of a troop's men is given as he comes, by the troop's trade. */
  arming: Map<string, readonly string[]>;
  spawn: PlaceChoice<'point'> | null;
  marches: March;
  target: PlaceChoice<'point'> | null;
  route: PlaceChoice<'route'> | null;
  pace: WavePace;
  endless: boolean;
  waves: number;
  first: number;
  interval: number;
}

/** „Fale ataków”: who attacks with which men, from where to where, when
 *  and how often. It opens with „Jak ma atakować wróg?”, whose other two answers write nothing here. */
export function createWavesForm(ctx: RecipeContext): RecipeView {
  const own = ctx.words.rules.recipes;
  const said = own.waves;
  const minutes = DEFAULT_WAVE_MINUTES * SECONDS_PER_MINUTE;
  const blank = (): Draft => {
    return {
      attacker: null,
      tribe: null,
      troops: [],
      arming: new Map(),
      spawn: null,
      marches: MARCH,
      target: null,
      route: null,
      pace: 'time',
      endless: true,
      waves: DEFAULT_WAVES,
      first: minutes,
      interval: minutes,
    };
  };
  let draft = blank();
  const attacker = (): Seat | null => {
    const seat = draft.attacker ?? armedComputerSeat(ctx.scope);
    return seated(ctx.scope, seat) ? seat : null;
  };
  const tribe = (): string | null => {
    const seat = attacker();
    return draft.tribe ?? (seat === null ? null : (ctx.reading.names.seatTribe(seat) ?? null));
  };
  const men = { min: LEAST_MEN, max: MISSION_SPAWN_HUMANS };
  const crowded = (): boolean =>
    draft.troops.reduce((sum, troop) => sum + troop.amount, 0) > MISSION_SPAWN_HUMANS;
  const longest = largest(slotPick({ list: 'conditions', line: blankGoal('timePassed') }, 'seconds'));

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
  question.append(heading, answer(said.byItself, said.byItselfText), answer(said.timed, said.timedText));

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
  const arming = element('div', 'editor-recipe__fields');
  let armed = '';
  let armings: FormControl[] = [];
  const showArming = (): void => {
    const shape = draft.troops.map((row) => row.slug).join(',');
    if (shape !== armed) {
      armed = shape;
      armings = draft.troops.map(({ slug }) =>
        armingControl(ctx, {
          key: `recipe.waves.arming.${slug}`,
          job: slug,
          name: ctx.choices.soldiers.find((soldier) => soldier.slug === slug)?.name ?? slug,
          read: () => draft.arming.get(slug) ?? [],
          write: (goods) => {
            draft.arming.set(slug, goods);
          },
        }),
      );
      arming.replaceChildren(...armings.map((control) => control.element));
    }
    for (const control of armings) control.show();
  };
  const armingNote = noteLine(said.armingNote);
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
  const marches = choiceField(
    ctx,
    'recipe.waves.marches',
    said.marches,
    () => [
      { id: MARCH, label: said.march },
      { id: ROUTE, label: said.marchRoute },
      { id: STAY, label: said.stay },
    ],
    () => draft.marches,
    (id) => {
      draft.marches = MARCHES.find((each) => each === id) ?? draft.marches;
    },
  );
  const pace = choiceField(
    ctx,
    'recipe.waves.pace',
    said.pace,
    () => PACES.map((id) => ({ id, label: said.paces[id] })),
    () => draft.pace,
    (id) => {
      draft.pace = PACES.find((each) => each === id) ?? draft.pace;
    },
  );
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
  const route = placeField(ctx, {
    key: 'recipe.waves.route',
    label: said.route,
    kind: 'route',
    recipe: own.names.waves,
    proposed: said.routeProposed,
    read: () => draft.route,
    write: (choice) => {
      draft.route = choice;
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
    min: MIN_WAVE_SECONDS,
    max: longest,
    clock: true,
  });
  // Why the interval has a least: what a map holds.
  interval.element.append(
    noteLine(formatMessage(said.shortest, { time: clockText(MIN_WAVE_SECONDS), men: MISSION_SPAWN_HUMANS })),
  );
  const tooMany = element('p', 'editor-fieldnote');
  write(tooMany, formatMessage(said.tooMany, { max: MISSION_SPAWN_HUMANS }));
  const intervalLabel = interval.element.querySelector('.editor-form__label');
  const grid = element('div', 'editor-form__grid');
  grid.append(
    attackerField.element,
    tribeField.element,
    spawn.element,
    marches.element,
    target.element,
    route.element,
    count.element,
    waves.element,
    first.element,
    pace.element,
    interval.element,
  );
  const root = element('div', 'editor-recipe__fields');
  root.append(question, grid, troops.element, tooMany, arming, armingNote);

  return {
    players: true,
    element: root,
    show() {
      for (const control of [
        attackerField,
        tribeField,
        spawn,
        marches,
        count,
        waves,
        first,
        pace,
        interval,
        troops,
      ])
        control.show();
      setHidden(target.element, draft.marches !== MARCH);
      if (draft.marches === MARCH) target.show();
      setHidden(route.element, draft.marches !== ROUTE);
      if (draft.marches === ROUTE) route.show();
      setHidden(interval.element, draft.pace === 'died');
      showArming();
      setHidden(armingNote, draft.troops.length === 0);
      setHidden(waves.element, draft.endless);
      setHidden(tooMany, !crowded());
      if (intervalLabel !== null) write(intervalLabel, draft.endless ? said.every : said.next);
    },
    focus: () => grid.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}]`)?.focus(),
    missing() {
      const parts: string[] = [];
      if (attacker() === null || tribe() === null) parts.push(said.parts.attacker);
      if (draft.troops.length === 0 || crowded()) parts.push(said.parts.troops);
      if (liveChoice(ctx, draft.spawn) === null) parts.push(said.parts.spawn);
      if (draft.marches === MARCH && liveChoice(ctx, draft.target) === null) parts.push(said.parts.target);
      if (draft.marches === ROUTE && liveChoice(ctx, draft.route) === null) parts.push(said.parts.route);
      return parts;
    },
    write() {
      const seat = attacker();
      const kind = tribe();
      const from = liveChoice(ctx, draft.spawn);
      const to = draft.marches === MARCH ? liveChoice(ctx, draft.target) : null;
      const along = draft.marches === ROUTE ? liveChoice(ctx, draft.route) : null;
      if (
        seat === null ||
        kind === null ||
        from === null ||
        (draft.marches === MARCH && to === null) ||
        (draft.marches === ROUTE && along === null)
      )
        throw new Error('rules: the attack waves recipe misses a field');
      return attackWaves(
        ctx.model,
        ctx.scope.subMap,
        {
          attacker: seat,
          tribe: kind,
          troops: draft.troops.map(({ slug, amount }): Troop => {
            const arming = draft.arming.get(slug) ?? [];
            return arming.length === 0 ? { job: slug, amount } : { job: slug, amount, arming };
          }),
          spawn: from,
          target: to,
          ...(along === null ? {} : { route: along }),
          group: { label: said.group, members: [] },
          // Endless waves that come first at their interval need no lead.
          first: draft.endless && draft.first === draft.interval ? draft.interval : draft.first,
          pace: draft.pace,
          interval: draft.interval,
          waves: draft.endless ? 'endless' : draft.waves,
        },
        {
          folder: own.names.waves,
          wave: said.wave,
          first: said.firstWave,
          numbered: (n) => formatMessage(said.numberedWave, { n }),
          armed: (job) =>
            formatMessage(said.armedGroup, {
              job: ctx.choices.soldiers.find((soldier) => soldier.slug === job)?.name ?? job,
            }),
        },
        ctx.reading.names.people,
      );
    },
    places: () =>
      [
        placeMark(ctx, draft.spawn, said.spawnProposed),
        draft.marches === MARCH ? placeMark(ctx, draft.target, said.targetProposed) : null,
        draft.marches === ROUTE ? routeMark(ctx, draft.route, said.routeProposed) : null,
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
