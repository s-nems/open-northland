import type { Group, GroupId, RuleId, Seat } from '@open-northland/data/map-format';
import {
  blankGoal,
  doneAtStart,
  type PlaceChoice,
  type Reacher,
  slotPick,
  type Trigger,
} from '@open-northland/editor/rules';
import { element, setHidden } from '../../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { selectControl } from '../addons/fields.js';
import {
  choiceField,
  type FormControl,
  formField,
  liveChoice,
  liveRule,
  numberField,
  placeField,
  placeMark,
  type RecipeContext,
  type RuleRefusal,
  ruleField,
  seated,
  seatField,
} from './fields.js';

/** Editor design value: a trigger after a time waits ten minutes of play to start with. */
const DEFAULT_SECONDS = 600;
/** A trigger after a time waits at least one second of play. */
const LEAST_SECONDS = 1;

/** Who reaching an area counts while the author sets it: a seat, or a people group of the map. */
export type ReacherDraft = { readonly seat: Seat } | { readonly group: GroupId } | null;

/** What the author set for a trigger, kept for the session; each kind reads its own fields. A seat
 *  left unset takes the recipe's own. */
export interface TriggerDraft {
  kind: Trigger['kind'];
  seconds: number;
  rule: RuleId | null;
  player: Seat | null;
  other: Seat | null;
  who: ReacherDraft;
  area: PlaceChoice<'area'> | null;
}

export function blankTrigger(kind: Trigger['kind']): TriggerDraft {
  return { kind, seconds: DEFAULT_SECONDS, rule: null, player: null, other: null, who: null, area: null };
}

/** The seats a recipe's trigger takes while the author leaves them: who meets whom, who reaches. */
export interface TriggerSeats {
  readonly player: () => Seat | null;
  readonly other: () => Seat | null;
}

/** The trigger fields of a recipe's form, and what they make of the draft. */
export interface TriggerFields<Kind extends Trigger['kind']> extends FormControl {
  /** The parts of the trigger still to set. */
  missing(): readonly string[];
  /** The trigger the draft holds; null while a part is missing. */
  trigger(): Extract<Trigger, { readonly kind: Kind }> | null;
  places(): readonly PlaceMark[];
}

/** The people group `id` while the map holds it as one; a group that left reads as not chosen. */
function liveGroup(ctx: RecipeContext, id: GroupId): Group | undefined {
  const group = ctx.reading.names.group(id);
  return group?.kind === 'people' ? group : undefined;
}

/** `draft` as a reacher while what it names stands on the map. */
export function liveReacher(ctx: RecipeContext, draft: ReacherDraft): Reacher | null {
  if (draft === null) return null;
  if ('seat' in draft) return seated(ctx.model, draft.seat) ? draft : null;
  return liveGroup(ctx, draft.group) === undefined ? null : { group: { held: draft.group } };
}

const SEAT = 'seat:';
const GROUP = 'group:';

/** „Kto dociera”: anyone of a seat, or someone of a people group of the map. */
export function reacherField(
  ctx: RecipeContext,
  key: string,
  label: string,
  read: () => ReacherDraft,
  put: (who: ReacherDraft) => void,
): FormControl {
  const said = ctx.words.rules.recipes.trigger;
  const { names } = ctx.reading;
  const quoted = (text: string) => formatMessage(ctx.words.rules.vocabulary.values.quoted, { text });
  const groupName = (group: Group) =>
    group.label ?? formatMessage(ctx.words.rules.slots.groupNumber, { number: group.number });
  const control = selectControl<null>({
    key,
    label,
    read: () => {
      const who = liveReacher(ctx, read());
      if (who === null) return '';
      return 'seat' in who ? `${SEAT}${who.seat}` : `${GROUP}${'held' in who.group ? who.group.held : ''}`;
    },
    choices: () => [
      { id: '', label: ctx.words.rules.recipes.field.choose, disabled: true },
      ...ctx.model.main.script.seats
        .filter((row) => row.type !== 'none')
        .map(({ seat }) => ({
          id: `${SEAT}${seat}`,
          label: formatMessage(said.anyone, { seat: names.seatText(seat, 'oblique') }),
        })),
      ...ctx.model.main.script.groups
        .filter((group) => group.kind === 'people')
        .map((group) => ({
          id: `${GROUP}${group.id}`,
          label: formatMessage(said.someone, { group: quoted(groupName(group)) }),
        })),
    ],
    write: (id) => {
      const seat = ctx.model.main.script.seats.find((row) => `${SEAT}${row.seat}` === id);
      const group = ctx.model.main.script.groups.find((each) => `${GROUP}${each.id}` === id);
      if (seat !== undefined) put({ seat: seat.seat });
      else if (group !== undefined) put({ group: group.id });
      ctx.changed();
    },
  });
  return formField(label, control);
}

/**
 * When a recipe's rule fires (RULES.md section 5), of the kinds the recipe offers: at the start, after a
 * time of play, once another rule has fired, once a seat has met another, or once someone reached an
 * area. A seat the author leaves takes the recipe's own.
 */
export function triggerFields<Kind extends Trigger['kind']>(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    /** The recipe's name, which the armed banner starts with. */
    readonly recipe: string;
    readonly kinds: readonly Kind[];
    readonly draft: () => TriggerDraft;
    readonly seats: TriggerSeats;
  },
): TriggerFields<Kind> {
  const said = ctx.words.rules.recipes.trigger;
  const { draft, key } = options;
  const { doneAtStart: done } = ctx.words.rules.slots;
  /** „już zadziałała” waits only for a rule the game does not read as done from the start. */
  const waitsFor: RuleRefusal = (held) => {
    const why = doneAtStart(held);
    return why === null ? null : done[why];
  };
  const time = slotPick({ list: 'conditions', line: blankGoal('TimeGone') }, 'seconds');
  const player = (): Seat | null => {
    const seat = draft().player ?? options.seats.player();
    return seated(ctx.model, seat) ? seat : null;
  };
  const other = (): Seat | null => {
    const seat = draft().other ?? options.seats.other();
    return seated(ctx.model, seat) ? seat : null;
  };
  const who = (): ReacherDraft => {
    const seat = options.seats.player();
    return draft().who ?? (seat === null ? null : { seat });
  };
  const kind = choiceField(
    ctx,
    `${key}.kind`,
    said.title,
    () => options.kinds.map((id) => ({ id, label: said.kinds[id] })),
    () => draft().kind,
    (id) => {
      const next = options.kinds.find((each) => each === id);
      if (next !== undefined) draft().kind = next;
    },
  );
  const seconds = numberField(ctx, {
    key: `${key}.seconds`,
    label: said.seconds,
    read: () => draft().seconds,
    write: (value) => {
      draft().seconds = value;
    },
    min: LEAST_SECONDS,
    max: time.kind === 'time' ? time.max : LEAST_SECONDS,
    clock: true,
  });
  const rule = ruleField(ctx, {
    key: `${key}.rule`,
    label: said.rule,
    read: () => draft().rule,
    put: (id) => {
      draft().rule = id;
    },
    refusal: waitsFor,
  });
  const meets = seatField(ctx, `${key}.player`, said.player, player, (seat) => {
    draft().player = seat;
  });
  const met = seatField(ctx, `${key}.other`, said.other, other, (seat) => {
    draft().other = seat;
  });
  const reacher = reacherField(ctx, `${key}.who`, said.who, who, (next) => {
    draft().who = next;
  });
  const area = placeField(ctx, {
    key: `${key}.area`,
    label: said.area,
    kind: 'area',
    recipe: options.recipe,
    proposed: said.areaProposed,
    read: () => draft().area,
    write: (choice) => {
      draft().area = choice;
    },
  });
  const sameSeat = element('p', 'editor-fieldnote');
  sameSeat.textContent = said.sameSeat;
  const grid = element('div', 'editor-addon__grid');
  grid.append(
    kind.element,
    seconds.element,
    rule.element,
    meets.element,
    met.element,
    reacher.element,
    area.element,
  );
  const root = element('div', 'editor-recipe__trigger');
  root.append(grid, sameSeat);
  const shows: Readonly<Record<string, readonly Trigger['kind'][]>> = {
    seconds: ['time'],
    rule: ['rule'],
    meets: ['met'],
    met: ['met'],
    reacher: ['reached'],
    area: ['reached'],
  };
  const parts: Readonly<Record<keyof typeof shows, FormControl>> = {
    seconds,
    rule,
    meets,
    met,
    reacher,
    area,
  };
  const apart = (): boolean => player() === null || player() !== other();
  const offered = (made: Trigger): made is Extract<Trigger, { readonly kind: Kind }> =>
    options.kinds.some((each) => each === made.kind);
  /** The trigger the draft holds of any kind; null while a part is missing. */
  function held(): Trigger | null {
    const set = draft();
    switch (set.kind) {
      case 'start':
        return { kind: 'start' };
      case 'time':
        return { kind: 'time', seconds: set.seconds };
      case 'rule': {
        const id = liveRule(ctx, set.rule, waitsFor);
        return id === null ? null : { kind: 'rule', rule: id };
      }
      case 'met': {
        const [a, b] = [player(), other()];
        return a === null || b === null || a === b ? null : { kind: 'met', player: a, other: b };
      }
      case 'reached': {
        const reaching = liveReacher(ctx, who());
        const where = liveChoice(ctx, set.area);
        return reaching === null || where === null ? null : { kind: 'reached', who: reaching, area: where };
      }
    }
  }

  return {
    element: root,
    show() {
      kind.show();
      setHidden(kind.element, options.kinds.length === 1);
      for (const [name, control] of Object.entries(parts)) {
        const shown = shows[name]?.includes(draft().kind) === true;
        setHidden(control.element, !shown);
        if (shown) control.show();
      }
      setHidden(sameSeat, draft().kind !== 'met' || apart());
    },
    missing() {
      switch (draft().kind) {
        case 'start':
        case 'time':
          return [];
        case 'rule':
          return liveRule(ctx, draft().rule, waitsFor) === null ? [said.parts.rule] : [];
        case 'met':
          return player() === null || other() === null || !apart() ? [said.parts.met] : [];
        case 'reached':
          return [
            ...(liveReacher(ctx, who()) === null ? [said.parts.who] : []),
            ...(liveChoice(ctx, draft().area) === null ? [said.parts.area] : []),
          ];
      }
    },
    trigger() {
      const made = held();
      return made !== null && offered(made) ? made : null;
    },
    places() {
      if (draft().kind !== 'reached') return [];
      const mark = placeMark(ctx, draft().area, said.areaProposed);
      return mark === null ? [] : [mark];
    },
  };
}
