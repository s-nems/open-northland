import type { Seat } from '@open-northland/data';
import {
  nextObjective,
  type Outcome,
  type PlaceChoice,
  type RevealedArea,
} from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import { noteLine } from '../../../controls/note.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { choiceField, type FormControl, type RecipeContext, switchField } from './fields/form.js';
import { type PageDraft, pageChoice, pageField, pageGone, pageWaits } from './fields/page.js';
import { liveChoice, placeField, placeMark } from './fields/place.js';
import { seated, seatField } from './fields/seats.js';
import { liveRule, type RuleRefusal, ruleField } from './fields/things.js';

const WHOLE_MAP = 'wholeMap';
const AREA = 'area';

/** What the author set for a reveal: an area of the map or the whole map. */
export interface RevealDraft {
  whole: boolean;
  area: PlaceChoice<'area'> | null;
}

/** „Co odkryć”: an area, picked like any place, or the whole map. */
export interface RevealFields extends FormControl {
  /** The area or the whole map the draft holds; null while the area is missing. */
  value(): RevealedArea | null;
  places(): readonly PlaceMark[];
}

export function revealFields(
  ctx: RecipeContext,
  options: { readonly key: string; readonly recipe: string; readonly draft: () => RevealDraft },
): RevealFields {
  const said = ctx.words.rules.recipes.reveal;
  const { draft } = options;
  const what = choiceField(
    ctx,
    `${options.key}.what`,
    said.what,
    () => [
      { id: AREA, label: said.area },
      { id: WHOLE_MAP, label: said.wholeMap },
    ],
    () => (draft().whole ? WHOLE_MAP : AREA),
    (id) => {
      draft().whole = id === WHOLE_MAP;
    },
  );
  const area = placeField(ctx, {
    key: `${options.key}.area`,
    label: said.area,
    kind: 'area',
    recipe: options.recipe,
    proposed: said.areaProposed,
    read: () => draft().area,
    write: (choice) => {
      draft().area = choice;
    },
  });
  const root = element('div', 'editor-addon__grid');
  root.append(what.element, area.element);
  return {
    element: root,
    show() {
      what.show();
      setHidden(area.element, draft().whole);
      if (!draft().whole) area.show();
    },
    value: () => (draft().whole ? WHOLE_MAP : liveChoice(ctx, draft().area)),
    places() {
      const mark = draft().whole ? null : placeMark(ctx, draft().area, said.areaProposed);
      return mark === null ? [] : [mark];
    },
  };
}

/** What the author set for what follows a recipe's rule, kept for the session. */
export interface OutcomeDraft {
  reveal: boolean;
  revealTo: Seat | null;
  revealed: RevealDraft;
  next: boolean;
  rule: RuleId | null;
  page: PageDraft;
  title: string;
  body: string;
}

export function blankOutcome(title: string, page: PageDraft = 'none'): OutcomeDraft {
  return {
    reveal: false,
    revealTo: null,
    revealed: { whole: false, area: null },
    next: false,
    rule: null,
    page,
    title,
    body: '',
  };
}

/** The parts of the outcome a recipe asks: a reveal, the next objective, a page under `page`'s label,
 *  optional where `optional`. */
export interface OutcomeParts {
  readonly reveal?: boolean;
  readonly next?: boolean;
  readonly page?: { readonly label: string; readonly optional: boolean };
}

/** The outcome fields of a recipe's form, and what they make of the draft. */
export interface OutcomeFields extends FormControl {
  /** The parts of the outcome still to set. */
  missing(): readonly string[];
  /** Whether the draft does anything: reveals, switches a goal on or shows a page. */
  does(): boolean;
  /** The outcome the draft holds; null while a part is missing. */
  outcome(): Outcome | null;
  places(): readonly PlaceMark[];
}

/**
 * What follows a recipe's rule, the parts every recipe shares: an area or the whole map revealed to a
 * seat, „Włącz następny cel” with the rule it switches on, and a page, new or the map's. The seat a
 * reveal goes to is `seat` while the author leaves it.
 */
export function outcomeFields(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly recipe: string;
    readonly draft: () => OutcomeDraft;
    readonly parts: OutcomeParts;
    readonly seat: () => Seat | null;
    /** The switch's label in place of „Włącz następny cel”. */
    readonly nextLabel?: string;
  },
): OutcomeFields {
  const own = ctx.words.rules.recipes;
  const said = own.outcome;
  const { draft, key, parts } = options;
  const revealTo = (): Seat | null => {
    const seat = draft().revealTo ?? options.seat();
    return seated(ctx.scope, seat) ? seat : null;
  };
  const reveal = switchField(
    ctx,
    `${key}.reveal`,
    said.reveal,
    () => draft().reveal,
    (on) => {
      draft().reveal = on;
    },
  );
  const to = seatField(ctx, `${key}.revealTo`, said.revealTo, revealTo, (seat) => {
    draft().revealTo = seat;
  });
  const revealed = revealFields(ctx, {
    key: `${key}.revealed`,
    recipe: options.recipe,
    draft: () => draft().revealed,
  });
  const next = switchField(
    ctx,
    `${key}.next`,
    options.nextLabel ?? said.next,
    () => draft().next,
    (on) => {
      draft().next = on;
    },
  );
  /** The next objective is a rule off at the start with a text in the mission objectives. */
  const objective: RuleRefusal = (held) =>
    nextObjective(held) ? null : held.active ? said.onAtStart : said.noGoal;
  const rule = ruleField(ctx, {
    key: `${key}.rule`,
    label: said.rule,
    read: () => draft().rule,
    put: (id) => {
      draft().rule = id;
    },
    refusal: objective,
  });
  const nextNote = noteLine(said.nextNote);
  const { page: pageOf } = parts;
  const page =
    pageOf === undefined
      ? null
      : pageField(ctx, {
          key: `${key}.page`,
          label: pageOf.label,
          optional: pageOf.optional,
          read: draft,
          write: (choice) => {
            draft().page = choice;
          },
          title: (text) => {
            draft().title = text;
          },
          body: (text) => {
            draft().body = text;
          },
        });
  const revealing = element('div', 'editor-addon__grid');
  revealing.append(reveal.element, to.element);
  const nexting = element('div', 'editor-addon__grid');
  nexting.append(next.element, rule.element);
  const root = element('div', 'editor-recipe__fields');
  if (parts.reveal === true) root.append(revealing, revealed.element);
  if (parts.next === true) root.append(nexting, nextNote);
  if (page !== null) root.append(page.element);
  const reveals = (): boolean => parts.reveal === true && draft().reveal;
  const switchesNext = (): boolean => parts.next === true && draft().next;

  return {
    element: root,
    show() {
      reveal.show();
      next.show();
      for (const [shown, controls] of [
        [reveals(), [to, revealed]],
        [switchesNext(), [rule]],
      ] as const) {
        for (const control of controls) {
          setHidden(control.element, !shown);
          if (shown) control.show();
        }
      }
      setHidden(nextNote, !switchesNext());
      page?.show();
    },
    does: () => reveals() || switchesNext() || (page !== null && draft().page !== 'none'),
    missing() {
      const gaps: string[] = [];
      if (reveals() && (revealTo() === null || revealed.value() === null)) gaps.push(said.parts.reveal);
      if (switchesNext() && liveRule(ctx, draft().rule, objective) === null) gaps.push(said.parts.next);
      if (page !== null && pageGone(ctx, draft())) gaps.push(own.field.page);
      else if (page !== null && pageWaits(draft())) gaps.push(said.parts.body);
      return gaps;
    },
    outcome() {
      const seat = revealTo();
      const area = revealed.value();
      if (reveals() && (seat === null || area === null)) return null;
      const nextRule = switchesNext() ? liveRule(ctx, draft().rule, objective) : null;
      if (switchesNext() && nextRule === null) return null;
      return {
        reveal: reveals() && seat !== null && area !== null ? { player: seat, area } : null,
        next: nextRule,
        page: page === null ? null : pageChoice(draft()),
      };
    },
    places: () => (reveals() ? revealed.places() : []),
  };
}

/** A heading over a part of a form. */
export function formHeading(text: string): HTMLElement {
  const heading = element('h4', 'on-section');
  write(heading, text);
  return heading;
}
