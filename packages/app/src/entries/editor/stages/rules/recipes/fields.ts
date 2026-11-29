import type {
  GroundTable,
  Group,
  GroupId,
  PageId,
  Place,
  Rule,
  RuleId,
  Seat,
  TributeId,
} from '@open-northland/data/map-format';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  type GroupKind,
  heldPlace,
  madePlace,
  type PageChoice,
  type PlaceChoice,
  type PlaceKind,
} from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setHidden, setTip, setValue, write } from '../../../../../hud/dom/parts/dom.js';
import { type DropdownChoice, dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { PlaceMark } from '../../../marks/layer.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createNote, type Note } from '../../../shell/note.js';
import { createPopover, type Popover } from '../../../shell/popover.js';
import { createShowOnMap } from '../../../shell/show-on-map.js';
import type { ContentChoice, ContentChoices } from '../addons/choices.js';
import { type Control, field, numberControl, selectControl, switchControl } from '../addons/fields.js';
import { typedTexts } from '../addons/parts.js';
import { type GuardedMap, markPlace } from '../map-marks.js';
import type { RuleReading } from '../reading.js';
import { type ChoiceEntry, choiceList } from '../slots/choice-list.js';
import { placeWhere } from '../slots/entries.js';
import { type MapPickDeps, pickPlace } from '../slots/map-picks.js';

/** What every recipe form reads and writes beside its own draft. */
export interface RecipeContext {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly choices: ContentChoices;
  /** What a place pick arms the map with. */
  readonly picks: MapPickDeps;
  /** The ground of the content's patterns, which tells a place on water from one on land. */
  readonly grounds: GroundTable;
  /** The editor's frame, which a list's popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** Open rule `id` in the list, as „Przejdź do tej reguły” does. */
  readonly openRule: (id: RuleId) => void;
  readonly map: GuardedMap;
  /** The map's language as a text field's tag shows it: „PL”. */
  readonly languageTag: string;
  /** Something the author set changed: the preview and the button follow. */
  readonly changed: () => void;
  readonly toast: (text: string) => void;
}

/** A control of a recipe's form over the form's own draft. */
export interface FormControl {
  readonly element: HTMLElement;
  /** Show what the draft holds, the map's things as they stand. */
  show(): void;
}

/** Nothing the add-on controls read: a recipe's controls read the form's draft in their closures. */
type Draftless = null;
const show = (control: Control<Draftless>) => () => control.show(null, true);

/** A labelled control of the form, its note under it. */
export function formField(
  label: string,
  control: Control<Draftless>,
  note: Note = createNote(),
): FormControl {
  return { element: field(label, control.element, null, note).element, show: show(control) };
}

/** The seats of the map in use, by number and name. */
export function seatChoices(ctx: RecipeContext): DropdownChoice<string>[] {
  return ctx.scope.script.seats
    .filter((row) => row.type !== 'none')
    .map(({ seat }) => ({ id: String(seat), label: ctx.reading.names.seatText(seat) }));
}

/** The lowest seat a person controls, else the lowest seat in use; null on a map without seats. */
export function humanSeat(scope: MapScopeModel): Seat | null {
  const seats = scope.script.seats.filter((row) => row.type !== 'none');
  return (seats.find((row) => row.type === 'human') ?? seats[0])?.seat ?? null;
}

/** The lowest seat a computer controls, else the last seat in use that is not `besides`. */
export function computerSeat(scope: MapScopeModel, besides: Seat | null): Seat | null {
  const seats = scope.script.seats.filter((row) => row.type !== 'none' && row.seat !== besides);
  return (seats.find((row) => row.type === 'computer') ?? seats.at(-1))?.seat ?? null;
}

/** The lowest seat a computer controls that has units on the map; null for none. */
export function armedComputerSeat(scope: MapScopeModel): Seat | null {
  const { seats, units } = scope.script;
  const armed = seats.find((row) => row.type === 'computer' && units.some((unit) => unit.seat === row.seat));
  return armed?.seat ?? null;
}

/** Whether `seat` is a seat of the map in use. */
export function seated(scope: MapScopeModel, seat: Seat | null): seat is Seat {
  return scope.script.seats.some((row) => row.seat === seat && row.type !== 'none');
}

export function seatField(
  ctx: RecipeContext,
  key: string,
  label: string,
  read: () => Seat | null,
  put: (seat: Seat) => void,
): FormControl {
  const control = selectControl<Draftless>({
    key,
    label,
    read: () => {
      const seat = read();
      return seat === null ? '' : String(seat);
    },
    choices: () => [
      { id: '', label: ctx.words.rules.recipes.field.choose, disabled: true },
      ...seatChoices(ctx),
    ],
    write: (id) => {
      put(Number(id));
      ctx.changed();
    },
    unknown: (seat) => ctx.reading.names.seatText(Number(seat)),
  });
  return formField(label, control);
}

/** A whole number from `min` to `max`, or a time of play in seconds where `clock`. */
export function numberField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly read: () => number;
    readonly write: (value: number) => void;
    readonly min: number;
    readonly max: number;
    readonly clock?: boolean;
  },
): FormControl {
  const form = ctx.words.rules.addons.form;
  const note = createNote(true);
  const clock = options.clock === true;
  const control = numberControl<Draftless>({
    key: options.key,
    label: options.label,
    read: options.read,
    bounds: () => ({ min: options.min, max: options.max }),
    tip: clock ? form.timeTip : form.bounds,
    note,
    texts: typedTexts(form, clock ? 'time' : 'number'),
    clock,
    write: (value) => {
      options.write(value);
      ctx.changed();
    },
  });
  return formField(options.label, control, note);
}

/** One of `choices`, by slug. */
export function choiceField(
  ctx: RecipeContext,
  key: string,
  label: string,
  choices: () => readonly DropdownChoice<string>[],
  read: () => string,
  put: (id: string) => void,
): FormControl {
  const control = selectControl<Draftless>({
    key,
    label,
    read,
    choices,
    write: (id) => {
      put(id);
      ctx.changed();
    },
  });
  return formField(label, control);
}

/** A yes or no of the draft, as a switch under its label. */
export function switchField(
  ctx: RecipeContext,
  key: string,
  label: string,
  read: () => boolean,
  put: (on: boolean) => void,
): FormControl {
  const control = switchControl<Draftless>({
    key,
    label,
    read,
    write: (on) => {
      put(on);
      ctx.changed();
    },
  });
  return formField(label, control);
}

/** Why a rule field does not take `rule`, in a few words; null where it does. */
export type RuleRefusal = (rule: Rule) => string | null;

/** `rule` while the map holds it and `refusal` takes it: a rule another stage or an undo took away, or
 *  changed so it no longer fits, reads as not chosen. */
export function liveRule(ctx: RecipeContext, rule: RuleId | null, refusal: RuleRefusal): RuleId | null {
  if (rule === null) return null;
  const held = ctx.scope.script.folders.flatMap((folder) => folder.rules).find((each) => each.id === rule);
  return held !== undefined && refusal(held) === null ? rule : null;
}

/** Group `id` while the map holds it as a group of `kind`; a group that left reads as not chosen. */
export function liveGroup(ctx: RecipeContext, id: GroupId | null, kind: GroupKind): GroupId | null {
  if (id === null) return null;
  return ctx.reading.names.group(id)?.kind === kind ? id : null;
}

/** Tribute `id` while the map holds it. */
export function liveTribute(ctx: RecipeContext, id: TributeId | null): TributeId | null {
  return id !== null && ctx.scope.script.tributes.some((each) => each.id === id) ? id : null;
}

/** A group of the map of `kind`, by its name or number. */
export function groupField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly kind: GroupKind;
    readonly read: () => GroupId | null;
    readonly put: (id: GroupId) => void;
  },
): FormControl {
  const name = (group: Group) =>
    group.label ?? formatMessage(ctx.words.rules.slots.groupNumber, { number: group.number });
  return choiceField(
    ctx,
    options.key,
    options.label,
    () => [
      { id: '', label: ctx.words.rules.recipes.field.choose, disabled: true },
      ...ctx.scope.script.groups
        .filter((group) => group.kind === options.kind)
        .map((group) => ({ id: group.id, label: name(group) })),
    ],
    () => liveGroup(ctx, options.read(), options.kind) ?? '',
    (id) => {
      const group = ctx.scope.script.groups.find((each) => each.id === id);
      if (group !== undefined) options.put(group.id);
    },
  );
}

/** A tribute of the map, by its name or number. */
export function tributeField(
  ctx: RecipeContext,
  key: string,
  label: string,
  read: () => TributeId | null,
  put: (id: TributeId) => void,
): FormControl {
  const { values } = ctx.words.rules.vocabulary;
  return choiceField(
    ctx,
    key,
    label,
    () => [
      { id: '', label: ctx.words.rules.recipes.field.choose, disabled: true },
      ...ctx.scope.script.tributes.map((tribute) => ({
        id: tribute.id,
        label: tribute.label ?? formatMessage(values.numbered, { number: tribute.slot }),
      })),
    ],
    () => liveTribute(ctx, read()) ?? '',
    (id) => {
      const tribute = ctx.scope.script.tributes.find((each) => each.id === id);
      if (tribute !== undefined) put(tribute.id);
    },
  );
}

/**
 * A rule of the map, as a slot's rule list offers it: a button with the rule's
 * title opens the list with its search, each rule the field does not take shown with why, and
 * „Przejdź do tej reguły” for the rule chosen. The list is made as it opens, so a map of hundreds of
 * rules costs nothing while the author types in the form.
 */
export function ruleField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly read: () => RuleId | null;
    readonly put: (rule: RuleId) => void;
    readonly refusal: RuleRefusal;
  },
): FormControl {
  const { words, reading } = ctx;
  const held = () => liveRule(ctx, options.read(), options.refusal);
  const anchor = button('on-res-select-btn editor-recipe__rule');
  anchor.setAttribute(KEY_ATTRIBUTE, options.key);
  anchor.setAttribute('aria-label', options.label);
  let popover: Popover | null = null;
  const close = (): void => {
    popover?.close();
    popover?.dispose();
    popover = null;
  };
  anchor.addEventListener('click', () => {
    if (popover !== null) {
      close();
      return;
    }
    const opened = createPopover(ctx.frame(), anchor, 'editor-slot-menu', options.label, {
      hidden: () => {
        popover?.dispose();
        popover = null;
      },
    });
    popover = opened;
    const chosen = held();
    const entries: ChoiceEntry[] = ctx.scope.script.folders.flatMap((folder) =>
      folder.rules.map((rule) => {
        const refused = options.refusal(rule);
        return {
          label: reading.title(rule.id),
          chosen: rule.id === chosen,
          ...(refused === null ? {} : { refused }),
          pick: () => {
            options.put(rule.id);
            close();
            anchor.focus();
            ctx.changed();
          },
        };
      }),
    );
    const parts: HTMLElement[] = [choiceList(entries, words.rules.slots, options.label)];
    if (chosen !== null) {
      const go = button('on-button editor-recipe__go');
      write(go, words.rules.slots.goToRule);
      go.addEventListener('click', () => {
        close();
        ctx.openRule(chosen);
      });
      parts.push(go);
    }
    opened.body.append(...parts);
    // Esc closes the list alone and gives the keyboard back to its button.
    opened.body.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
      anchor.focus();
    });
    opened.toggle();
    (
      opened.body.querySelector<HTMLElement>('input[type="search"]') ??
      opened.body.querySelector<HTMLElement>('[aria-pressed="true"]')
    )?.focus();
  });
  const holder = element('span', 'on-res-field editor-addon__select');
  holder.append(anchor);
  return {
    element: field(options.label, holder, null, createNote()).element,
    show() {
      const rule = held();
      write(anchor, rule === null ? words.rules.recipes.field.choose : reading.title(rule));
    },
  };
}

/** A line of text the author types, in the map's language. */
export function textField(
  ctx: RecipeContext,
  key: string,
  label: string,
  read: () => string,
  put: (text: string) => void,
  multiline = false,
): FormControl & { readonly input: HTMLInputElement | HTMLTextAreaElement } {
  const input = multiline
    ? element('textarea', 'editor-addon__input editor-recipe__text')
    : quietTextField(element('input', 'editor-addon__input editor-addon__text'));
  if (input instanceof HTMLInputElement) input.type = 'text';
  input.setAttribute(KEY_ATTRIBUTE, key);
  input.setAttribute('aria-label', label);
  input.addEventListener('input', () => {
    put(input.value);
    ctx.changed();
  });
  const holder = element('div', 'editor-addon__field');
  const caption = element('span', 'editor-addon__label');
  write(caption, label);
  holder.append(caption, input);
  return {
    element: holder,
    input,
    show() {
      if (input.value === read()) return;
      if (input instanceof HTMLInputElement) setValue(input, read());
      else input.value = read();
    },
  };
}

/** The place the draft holds, as a mark the map draws while the form shows. */
export function placeMark(ctx: RecipeContext, choice: PlaceChoice | null, label: string): PlaceMark | null {
  if (choice === null) return null;
  const place = 'held' in choice ? ctx.reading.names.place(choice.held) : choice.place;
  if (place === undefined) return null;
  const size = place.kind === 'area' ? place.range : place.kind === 'square' ? place.half : 0;
  const name = 'held' in choice ? (ctx.reading.names.place(choice.held)?.label ?? label) : choice.label;
  return { kind: place.kind, hx: place.hx, hy: place.hy, size, label: name, lit: true };
}

/**
 * `choice` as long as what it names stands on the map: a place of the map another stage or an undo
 * took away reads as not chosen, so the form asks for it again and never writes a rule that names it.
 */
export function liveChoice<Kind extends PlaceKind>(
  ctx: RecipeContext,
  choice: PlaceChoice<Kind> | null,
): PlaceChoice<Kind> | null {
  if (choice === null || !('held' in choice)) return choice;
  return ctx.reading.names.place(choice.held) === undefined ? null : choice;
}

/** Whether the draft's page is one the map no longer holds. */
export function pageGone(ctx: RecipeContext, draft: { readonly page: PageDraft }): boolean {
  const { page } = draft;
  return typeof page !== 'string' && !ctx.scope.briefing.pages.some((each) => each.id === page.held);
}

/** The value of a new place the draft holds in a place field's list. */
const MADE = 'made';

/**
 * A place of `kind` (a select plus „Wskaż na mapie”, the same
 * pick as a slot): one the map holds, or a new one picked on the map and named in the pick's dialog,
 * which the recipe makes with its rules in one step.
 */
export function placeField<Kind extends PlaceKind>(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly kind: Kind;
    /** The recipe's name, which the armed banner starts with. */
    readonly recipe: string;
    /** The name the pick's dialog proposes. */
    readonly proposed: string;
    readonly read: () => PlaceChoice<Kind> | null;
    readonly write: (choice: PlaceChoice<Kind>) => void;
  },
): FormControl {
  const own = ctx.words.rules.recipes.field;
  const values = { words: ctx.words.rules, reading: ctx.reading };
  const nameOf = (place: Place): string => place.label ?? placeWhere(place, values);
  const select = selectControl<Draftless>({
    key: options.key,
    label: options.label,
    read: () => {
      const choice = liveChoice(ctx, options.read());
      return choice === null ? '' : 'held' in choice ? choice.held : MADE;
    },
    choices: () => {
      const held = options.read();
      return [
        { id: '', label: own.choose, disabled: true },
        ...ctx.scope.script.places
          .filter((place) => place.kind === options.kind)
          .map((place) => ({ id: place.id, label: nameOf(place) })),
        ...(held !== null && 'place' in held
          ? [{ id: MADE, label: formatMessage(own.made, { name: held.label }) }]
          : []),
      ];
    },
    write: (id) => {
      const place = ctx.scope.script.places.find((each) => each.id === id);
      const choice = place === undefined ? null : heldPlace(place, options.kind);
      if (choice !== null) options.write(choice);
      ctx.changed();
    },
  });
  const pick = button('on-button editor-recipe__pick', GLYPH.crosshair);
  pick.append(own.pick);
  setTip(pick, own.pick);
  pick.addEventListener('click', () => {
    const texts = {
      purpose: formatMessage(own.banner, { recipe: options.recipe, field: options.label }),
      detail: formatMessage(own.bannerTip, { field: options.label }),
      proposed: options.proposed,
    };
    pickPlace(
      ctx.picks,
      options.kind,
      texts,
      (place, label) => {
        const choice = madePlace(place, options.kind, label);
        if (choice !== null) options.write(choice);
        ctx.map.reveal(place.hx, place.hy);
        ctx.changed();
      },
      () => pick.focus({ preventScroll: true }),
    );
  });
  const shown = createShowOnMap(ctx.words.shell);
  const line = element('span', 'editor-recipe__place');
  line.append(select.element, shown.element, pick);
  const note = createNote();
  const holder = field(options.label, line, null, note).element;
  return {
    element: holder,
    show() {
      select.show(null, true);
      const mark = placeMark(ctx, liveChoice(ctx, options.read()), options.label);
      shown.set(
        mark === null ? null : () => ctx.map.showPlace(markPlace(mark, ctx.picks.nodes)),
        mark?.label,
      );
    },
  };
}

/** What a page field holds: a page the map has, a new page, or none where the field allows none. */
export type PageDraft = { readonly held: PageId } | 'new' | 'none';

/** A page field: a page the map holds, a new page with its title and text, or none where `optional`. */
export function pageField(
  ctx: RecipeContext,
  options: {
    readonly key: string;
    readonly label: string;
    readonly optional: boolean;
    readonly read: () => { readonly page: PageDraft; readonly title: string; readonly body: string };
    readonly write: (page: PageDraft) => void;
    readonly title: (text: string) => void;
    readonly body: (text: string) => void;
  },
): FormControl {
  const own = ctx.words.rules.recipes.field;
  const NEW = 'new';
  const NONE = 'none';
  const select = choiceField(
    ctx,
    options.key,
    options.label,
    () => [
      ...(options.optional ? [{ id: NONE, label: own.noPage }] : []),
      { id: NEW, label: own.newPage },
      ...ctx.scope.briefing.pages.map((page) => ({ id: page.id, label: page.label })),
    ],
    () => {
      const draft = options.read();
      const { page } = draft;
      if (pageGone(ctx, draft)) return '';
      return typeof page === 'string' ? page : page.held;
    },
    (id) => {
      const page = ctx.scope.briefing.pages.find((each) => each.id === id);
      options.write(page !== undefined ? { held: page.id } : id === NONE ? 'none' : 'new');
    },
  );
  const language = { language: ctx.languageTag };
  const title = textField(
    ctx,
    `${options.key}.title`,
    formatMessage(own.pageTitle, language),
    () => options.read().title,
    options.title,
  );
  const body = textField(
    ctx,
    `${options.key}.body`,
    formatMessage(own.pageBody, language),
    () => options.read().body,
    options.body,
    true,
  );
  const note = element('p', 'editor-note');
  write(note, own.pagesNote);
  // In a room every player's mission window opens on the page.
  const room = element('p', 'editor-note');
  write(room, own.lobbyPage);
  const holder = element('div', 'editor-recipe__page');
  holder.append(select.element, title.element, body.element, note, room);
  return {
    element: holder,
    show() {
      select.show();
      setHidden(room, ctx.scope.script.lobby === undefined || options.read().page === 'none');
      const fresh = options.read().page === 'new';
      setHidden(title.element, !fresh);
      setHidden(body.element, !fresh);
      setHidden(note, !fresh);
      if (fresh) {
        title.show();
        body.show();
      }
    },
  };
}

/** The page choice a page draft writes, or null for none. */
export function pageChoice(draft: {
  readonly page: PageDraft;
  readonly title: string;
  readonly body: string;
}): PageChoice | null {
  const { page } = draft;
  if (page === 'none') return null;
  if (page === 'new') return { title: draft.title, body: draft.body };
  return page;
}

/** Whether a page draft still needs its text: a new page without a body. */
export const pageWaits = (draft: { readonly page: PageDraft; readonly body: string }): boolean =>
  draft.page === 'new' && draft.body.trim() === '';

/** The content choices as a dropdown's entries. */
export const contentEntries = (list: ContentChoices['jobs']): DropdownChoice<string>[] =>
  list.map((choice) => ({ id: choice.slug, label: choice.name }));

/** A row of `amountRows`: a content choice and how many of it. */
export interface AmountRow {
  readonly slug: string;
  readonly amount: number;
}

/**
 * Rows of a content choice and an amount each, as a wave's men or a price's goods: each row's amount,
 * a button that removes it while more than `least` rows stand, and a dropdown that adds a choice no row
 * holds, while fewer than `most` rows stand.
 */
export function amountRows(
  ctx: Pick<RecipeContext, 'words' | 'changed'>,
  options: {
    readonly key: string;
    readonly caption: string;
    readonly add: string;
    /** The remove button's label, filled with the choice's `{name}`. */
    readonly remove: string;
    readonly amount: string;
    readonly choices: () => readonly ContentChoice[];
    readonly rows: () => AmountRow[];
    readonly bounds: { readonly min: number; readonly max: number };
    /** A new row's amount. */
    readonly fresh: number;
    readonly most: number;
    readonly least?: number;
  },
): FormControl {
  const form = ctx.words.rules.addons.form;
  const { rows } = options;
  const root = element('div', 'editor-addon__rows');
  const caption = element('h5', 'editor-addon__caption');
  write(caption, options.caption);
  const list = element('div', 'editor-recipe__amounts');
  const note = createNote(true);
  note.clearsOnLeaving(list);
  const add = dropdownControl<string>({
    label: options.add,
    className: 'on-res-select',
    entries: [],
    active: '',
    onPick: (slug) => {
      rows().push({ slug, amount: options.fresh });
      ctx.changed();
      list.querySelector<HTMLElement>(`[${KEY_ATTRIBUTE}="${options.key}.${rows().length - 1}"]`)?.focus();
    },
  });
  add.button.setAttribute(KEY_ATTRIBUTE, `${options.key}.add`);
  const addField = element('span', 'on-res-field editor-addon__select editor-addon__pick');
  addField.append(add.root);
  root.append(caption, list, note.element, addField);
  const nameOf = (slug: string) => options.choices().find((choice) => choice.slug === slug)?.name ?? slug;
  let drawn = '';
  let amounts: Control<Draftless>[] = [];
  return {
    element: root,
    show() {
      add.setEntries([
        { id: '', label: options.add, disabled: true },
        ...options
          .choices()
          .filter((choice) => !rows().some((row) => row.slug === choice.slug))
          .map((choice) => ({ id: choice.slug, label: choice.name })),
      ]);
      add.setActive('');
      setHidden(addField, rows().length >= options.most);
      const shape = rows()
        .map((row) => row.slug)
        .join(',');
      if (shape === drawn) {
        for (const amount of amounts) amount.show(null, true);
        return;
      }
      const removable = rows().length > (options.least ?? 0);
      drawn = shape;
      amounts = [];
      list.replaceChildren(
        ...rows().map((held, at) => {
          const row = element('div', 'editor-recipe__amount');
          const name = element('span', 'editor-recipe__amount-name');
          write(name, nameOf(held.slug));
          const amount = numberControl<Draftless>({
            key: `${options.key}.${at}`,
            label: `${options.amount}: ${nameOf(held.slug)}`,
            read: () => rows()[at]?.amount,
            bounds: () => options.bounds,
            tip: form.bounds,
            note,
            texts: typedTexts(form, 'number'),
            write: (value) => {
              const kept = rows()[at];
              if (kept !== undefined) rows()[at] = { ...kept, amount: value };
              ctx.changed();
            },
          });
          amount.show(null, true);
          amounts.push(amount);
          const label = formatMessage(options.remove, { name: nameOf(held.slug) });
          const remove = button('editor-addon__remove', GLYPH.close);
          remove.setAttribute('aria-label', label);
          setTip(remove, label);
          setHidden(remove, !removable);
          remove.addEventListener('click', () => {
            rows().splice(at, 1);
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

/** „Dla wprawnych”: a fold, closed to start with, of the questions few maps need. */
export function advancedFold(ctx: RecipeContext, ...parts: readonly HTMLElement[]): HTMLElement {
  const fold = element('details', 'editor-recipe__advanced');
  const summary = element('summary', '');
  write(summary, ctx.words.rules.recipes.field.advanced);
  fold.append(summary, ...parts);
  return fold;
}
