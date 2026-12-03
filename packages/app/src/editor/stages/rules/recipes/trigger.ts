import type { Seat } from '@open-northland/data';
import {
  blankGoal,
  doneAtStart,
  type PlaceChoice,
  type Reacher,
  slotPick,
  TRIGGER_KINDS,
  type Trigger,
} from '@open-northland/editor/rules';
import { type Group, type GroupId, idNumber, type RuleId, type TributeId } from '@open-northland/map-format';
import { element, setHidden } from '../../../../hud/dom/parts/dom.js';
import { formatMessage } from '../../../../i18n/index.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { shownLabel } from '../../../reading/names.js';
import { selectControl } from '../form/fields.js';
import { choiceField, type FormControl, formField, numberField, type RecipeContext } from './fields/form.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import { seated, seatField } from './fields/seats.js';
import {
  groupField,
  liveGroup,
  liveRule,
  liveTribute,
  type RuleRefusal,
  ruleField,
  tributeField,
} from './fields/things.js';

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
  tribute: TributeId | null;
  group: GroupId | null;
  loser: Seat | null;
}

export function blankTrigger(kind: Trigger['kind']): TriggerDraft {
  return {
    kind,
    seconds: DEFAULT_SECONDS,
    rule: null,
    player: null,
    other: null,
    who: null,
    area: null,
    tribute: null,
    group: null,
    loser: null,
  };
}

/** The seats a recipe's trigger takes while the author leaves them: who meets whom, who reaches, who
 *  is defeated. */
export interface TriggerSeats {
  readonly player: () => Seat | null;
  readonly other: () => Seat | null;
}

/** The trigger fields of a recipe's form, and what they make of the draft. */
export interface TriggerFields extends FormControl {
  /** The parts of the trigger still to set. */
  missing(): readonly string[];
  /** The trigger the draft holds; null while a part is missing. */
  trigger(): Trigger | null;
  places(): readonly PlaceMark[];
}

/** `draft` as a reacher while what it names stands on the map. */
export function liveReacher(ctx: RecipeContext, draft: ReacherDraft): Reacher | null {
  if (draft === null) return null;
  if ('seat' in draft) return seated(ctx.scope, draft.seat) ? draft : null;
  return liveGroup(ctx, draft.group, 'people') === null ? null : { group: { held: draft.group } };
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
    shownLabel(group.label) ??
    formatMessage(ctx.words.rules.slots.groupNumber, { number: idNumber(group.id) });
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
      ...ctx.scope.script.seats
        .filter((row) => row.control !== 'none')
        .map(({ seat }) => ({
          id: `${SEAT}${seat}`,
          label: formatMessage(said.anyone, { seat: names.seatText(seat, 'oblique') }),
        })),
      ...ctx.scope.script.groups
        .filter((group) => group.kind === 'people')
        .map((group) => ({
          id: `${GROUP}${group.id}`,
          label: formatMessage(said.someone, { group: quoted(groupName(group)) }),
        })),
    ],
    write: (id) => {
      const seat = ctx.scope.script.seats.find((row) => `${SEAT}${row.seat}` === id);
      const group = ctx.scope.script.groups.find((each) => `${GROUP}${each.id}` === id);
      if (seat !== undefined) put({ seat: seat.seat });
      else if (group !== undefined) put({ group: group.id });
      ctx.changed();
    },
  });
  return formField(label, control);
}

/** The fields each trigger kind shows beside the choice of kind. */
type Part = 'seconds' | 'rule' | 'meets' | 'met' | 'reacher' | 'area' | 'tribute' | 'group' | 'loser';
const SHOWN: Readonly<Record<Trigger['kind'], readonly Part[]>> = {
  start: [],
  time: ['seconds'],
  rule: ['rule'],
  met: ['meets', 'met'],
  reached: ['reacher', 'area'],
  tribute: ['tribute'],
  died: ['group'],
  defeated: ['loser'],
};

/**
 * „Kiedy” of a recipe's form, the one list every recipe shares: at the start, after a time of play,
 * once someone reached an area, once another rule has fired, once a seat has met another, once a
 * tribute is paid, once nobody of a people group lives, or once a seat is out of the game. A recipe
 * leaves out a kind that makes no sense for it; where `chooser` is false the recipe sets the kind
 * itself and the list stays hidden. A seat the author leaves takes the recipe's own.
 */
export function triggerFields(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    /** The recipe's name, which the armed banner starts with. */
    readonly recipe: string;
    readonly draft: () => TriggerDraft;
    readonly seats: TriggerSeats;
    readonly except?: readonly Trigger['kind'][];
    readonly chooser?: boolean;
    /** The list's label in place of „Kiedy”. */
    readonly label?: string;
  },
): TriggerFields {
  const said = ctx.words.rules.recipes.trigger;
  const { draft, key } = options;
  const kinds = TRIGGER_KINDS.filter((kind) => options.except?.includes(kind) !== true);
  const { doneAtStart: done } = ctx.words.rules.slots;
  /** „już zadziałała” waits only for a rule the game does not read as done from the start. */
  const waitsFor: RuleRefusal = (held) => {
    const why = doneAtStart(held);
    return why === null ? null : done[why];
  };
  const time = slotPick({ list: 'conditions', line: blankGoal('timePassed') }, 'seconds');
  const seatOf = (seat: Seat | null): Seat | null => (seated(ctx.scope, seat) ? seat : null);
  const player = (): Seat | null => seatOf(draft().player ?? options.seats.player());
  const other = (): Seat | null => seatOf(draft().other ?? options.seats.other());
  const loser = (): Seat | null => seatOf(draft().loser ?? options.seats.other());
  const who = (): ReacherDraft => {
    const seat = options.seats.player();
    return draft().who ?? (seat === null ? null : { seat });
  };
  const kind = choiceField(
    ctx,
    `${key}.kind`,
    options.label ?? said.title,
    () => kinds.map((id) => ({ id, label: said.kinds[id] })),
    () => draft().kind,
    (id) => {
      const next = kinds.find((each) => each === id);
      if (next !== undefined) draft().kind = next;
    },
  );
  const parts: Readonly<Record<Part, FormControl>> = {
    seconds: numberField(ctx, {
      key: `${key}.seconds`,
      label: said.seconds,
      read: () => draft().seconds,
      write: (value) => {
        draft().seconds = value;
      },
      min: LEAST_SECONDS,
      max: time.kind === 'time' ? time.max : LEAST_SECONDS,
      clock: true,
    }),
    rule: ruleField(ctx, {
      key: `${key}.rule`,
      label: said.rule,
      read: () => draft().rule,
      put: (id) => {
        draft().rule = id;
      },
      refusal: waitsFor,
    }),
    meets: seatField(ctx, `${key}.player`, said.player, player, (seat) => {
      draft().player = seat;
    }),
    met: seatField(ctx, `${key}.other`, said.other, other, (seat) => {
      draft().other = seat;
    }),
    reacher: reacherField(ctx, `${key}.who`, said.who, who, (next) => {
      draft().who = next;
    }),
    area: placeField(ctx, {
      key: `${key}.area`,
      label: said.area,
      kind: 'area',
      recipe: options.recipe,
      proposed: said.areaProposed,
      read: () => draft().area,
      write: (choice) => {
        draft().area = choice;
      },
    }),
    tribute: tributeField(
      ctx,
      `${key}.tribute`,
      said.tribute,
      () => draft().tribute,
      (id) => {
        draft().tribute = id;
      },
    ),
    group: groupField(ctx, {
      key: `${key}.group`,
      label: said.group,
      kind: 'people',
      read: () => draft().group,
      put: (id) => {
        draft().group = id;
      },
    }),
    loser: seatField(ctx, `${key}.loser`, said.loser, loser, (seat) => {
      draft().loser = seat;
    }),
  };
  const sameSeat = element('p', 'editor-fieldnote');
  sameSeat.textContent = said.sameSeat;
  const noTribute = element('p', 'editor-note');
  noTribute.textContent = said.noTribute;
  const grid = element('div', 'editor-addon__grid');
  grid.append(kind.element, ...Object.values(parts).map((part) => part.element));
  const root = element('div', 'editor-recipe__trigger');
  root.append(grid, sameSeat, noTribute);
  const apart = (): boolean => player() === null || player() !== other();
  /** The trigger the draft holds; null while a part is missing. */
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
      case 'tribute': {
        const tribute = liveTribute(ctx, set.tribute);
        return tribute === null ? null : { kind: 'tribute', tribute };
      }
      case 'died': {
        const group = liveGroup(ctx, set.group, 'people');
        return group === null ? null : { kind: 'died', people: { held: group } };
      }
      case 'defeated': {
        const seat = loser();
        return seat === null ? null : { kind: 'defeated', player: seat };
      }
    }
  }
  /** The part of the trigger the draft still lacks, in a few words. */
  const gaps: Readonly<Record<Trigger['kind'], () => readonly string[]>> = {
    start: () => [],
    time: () => [],
    rule: () => (liveRule(ctx, draft().rule, waitsFor) === null ? [said.parts.rule] : []),
    met: () => (player() === null || other() === null || !apart() ? [said.parts.met] : []),
    reached: () => [
      ...(liveReacher(ctx, who()) === null ? [said.parts.who] : []),
      ...(liveChoice(ctx, draft().area) === null ? [said.parts.area] : []),
    ],
    tribute: () => (liveTribute(ctx, draft().tribute) === null ? [said.parts.tribute] : []),
    died: () => (liveGroup(ctx, draft().group, 'people') === null ? [said.parts.group] : []),
    defeated: () => (loser() === null ? [said.parts.loser] : []),
  };

  return {
    element: root,
    show() {
      if (!kinds.includes(draft().kind as (typeof kinds)[number])) draft().kind = kinds[0] ?? 'start';
      kind.show();
      setHidden(kind.element, options.chooser === false || kinds.length === 1);
      const shown = SHOWN[draft().kind];
      for (const [name, control] of Object.entries(parts) as [Part, FormControl][]) {
        const on = shown.includes(name);
        setHidden(control.element, !on);
        if (on) control.show();
      }
      setHidden(sameSeat, draft().kind !== 'met' || apart());
      setHidden(noTribute, draft().kind !== 'tribute' || ctx.scope.script.tributes.length > 0);
    },
    missing: () => gaps[draft().kind](),
    trigger: held,
    places() {
      if (draft().kind !== 'reached') return [];
      const mark = placeMark(ctx, draft().area, said.areaProposed);
      return mark === null ? [] : [mark];
    },
  };
}
