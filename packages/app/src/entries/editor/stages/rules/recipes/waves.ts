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
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createNote } from '../../../shell/note.js';
import { numberControl } from '../addons/fields.js';
import { typedTexts } from '../addons/parts.js';
import {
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
  troops: Troop[];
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
      troops: job === undefined ? [] : [{ job, amount: DEFAULT_MEN }],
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
  const troops = createTroops(ctx, () => draft.troops, men);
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
          troops: draft.troops,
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

/** The professions of a wave and how many men of each, with a dropdown that adds a profession. */
function createTroops(
  ctx: RecipeContext,
  troops: () => Troop[],
  men: { readonly min: number; readonly max: number },
): { readonly element: HTMLElement; show(): void } {
  const said = ctx.words.rules.recipes.waves;
  const form = ctx.words.rules.addons.form;
  const root = element('div', 'editor-addon__rows');
  const caption = element('h5', 'editor-addon__caption');
  write(caption, said.troops);
  const rows = element('div', 'editor-recipe__troops');
  const note = createNote(true);
  note.clearsOnLeaving(rows);
  const add = dropdownControl<string>({
    label: said.addTroop,
    className: 'on-res-select',
    entries: [],
    active: '',
    onPick: (job) => {
      troops().push({ job, amount: DEFAULT_MEN });
      ctx.changed();
      rows
        .querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="recipe.waves.troop.${troops().length - 1}"]`)
        ?.focus();
    },
  });
  add.button.setAttribute(KEY_ATTRIBUTE, 'recipe.waves.addTroop');
  const addField = element('span', 'on-res-field editor-addon__select editor-addon__pick');
  addField.append(add.root);
  root.append(caption, rows, note.element, addField);
  const jobName = (job: string) =>
    ctx.choices.soldiers.find((choice) => choice.slug === job)?.name ?? ctx.reading.names.content('job', job);
  let drawn = '';
  let amounts: { show(value: null, enabled: boolean): void }[] = [];
  return {
    element: root,
    show() {
      const shape = troops()
        .map((troop) => troop.job)
        .join(',');
      add.setEntries([
        { id: '', label: said.addTroop, disabled: true },
        ...ctx.choices.soldiers
          .filter((choice) => !troops().some((troop) => troop.job === choice.slug))
          .map((choice) => ({ id: choice.slug, label: choice.name })),
      ]);
      add.setActive('');
      if (shape === drawn) {
        for (const amount of amounts) amount.show(null, true);
        return;
      }
      drawn = shape;
      amounts = [];
      rows.replaceChildren(
        ...troops().map((troop, at) => {
          const row = element('div', 'editor-recipe__troop');
          const name = element('span', 'editor-recipe__troop-name');
          write(name, jobName(troop.job));
          const amount = numberControl<null>({
            key: `recipe.waves.troop.${at}`,
            label: `${said.amount}: ${jobName(troop.job)}`,
            read: () => troops()[at]?.amount,
            bounds: () => men,
            tip: form.bounds,
            note,
            texts: typedTexts(form, 'number'),
            write: (value) => {
              const held = troops()[at];
              if (held !== undefined) troops()[at] = { ...held, amount: value };
              ctx.changed();
            },
          });
          amount.show(null, true);
          amounts.push(amount);
          const label = formatMessage(said.removeTroop, { name: jobName(troop.job) });
          const remove = button('editor-addon__remove', GLYPH.close);
          remove.setAttribute('aria-label', label);
          setTip(remove, label);
          remove.addEventListener('click', () => {
            troops().splice(at, 1);
            ctx.changed();
            add.button.focus();
          });
          row.append(name, amount.element, remove);
          return row;
        }),
      );
    },
  };
}
