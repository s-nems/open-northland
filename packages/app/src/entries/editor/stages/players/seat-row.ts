import { MAP_PLAYER_COLORS } from '@open-northland/data';
import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import {
  OFFERED_CONTROLS,
  playerStep,
  type SeatControl,
  scriptEdit,
  seatControl,
  setColour,
  setTribe,
  type WrittenControl,
} from '@open-northland/editor/players';
import { GLYPH } from '../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setHidden,
  setStyleVar,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../shell/control-key.js';
import { createNote } from '../../shell/note.js';
import { seatChipOf, seatColourName } from '../../shell/seat-ink.js';
import { showStored, writeStored } from '../../shell/stored-text.js';
import { lifts, liftsOf } from './bans.js';
import { noticeLine, type PlayersContext, withHeld } from './context.js';
import { createTeamPick } from './team-pick.js';
import { contentName, type PlayersView, typedName } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

/** The controls of a row the keyboard can be handed to. */
export type RowControl = 'number' | 'name' | 'colour' | 'tribe' | 'control' | 'team' | 'place' | 'remove';

/** The key of a row's control. */
export const rowKey = (seat: Seat, control: RowControl): string => `seat.${seat}.${control}`;

/** One player's row of the roster. */
export interface SeatRow {
  readonly element: HTMLElement;
  show(view: PlayersView, entry: SeatEntry, selected: boolean): void;
}

/** What a row asks of the roster: select its player (bring its detail into view, centre the map on its
 *  start), change who plays it, name it, delete it. Naming says why the map refused the name, or null. */
export interface SeatRowEvents {
  select(seat: Seat, how: { readonly reveal: boolean; readonly centre: boolean }): void;
  /** Arm „Postaw start” for the player, or disarm it while it is armed. */
  place(seat: Seat): void;
  /** The seat whose start the map is armed for, or null. */
  armed(): Seat | null;
  control(seat: Seat, control: WrittenControl): void;
  name(seat: Seat, typed: string): string | null;
  /** Delete the player, asking first where it holds anything. */
  remove(seat: Seat): void;
}

/** A line naming the lobby's own words for the seat: „AI mapy”, „Komputer”, „Brak”, „Bezczynny”. */
function lobbyWords(text: string): string {
  const lobby = messages().mainMenu.lobby;
  return formatMessage(text, {
    mapAi: lobby.vacantMapAi,
    computer: lobby.vacantComputer,
    absent: lobby.vacantAbsent,
    idle: lobby.vacantIdle,
  });
}

/** The words of each control, the lobby's for those the lobby shows. */
export function controlName(ctx: Pick<PlayersContext, 'words'>, control: SeatControl): string {
  const lobby = messages().mainMenu.lobby;
  const own = ctx.words.players.controls;
  switch (control) {
    case 'human':
      return lobby.human;
    case 'computer':
      return lobby.vacantComputer;
    case 'mapAi':
      return lobby.vacantMapAi;
    case 'room':
      return own.room;
    case 'closed':
      return own.closed;
    case 'idle':
      return lobby.vacantIdle;
  }
}

/** A round swatch of the CSS colour `fill`, as an image a dropdown's choice shows. */
function swatchImage(fill: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="${fill}" stroke="#000" stroke-opacity=".6"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** A dropdown of the game's look in its field, its button keyed. */
function pickField(key: string, label: string, onPick: (id: string) => void) {
  const dropdown = dropdownControl<string>({
    label,
    className: 'on-res-select',
    entries: [],
    active: '',
    onPick,
  });
  dropdown.button.setAttribute(KEY_ATTRIBUTE, key);
  const root = element('span', 'on-res-field editor-players__select');
  root.append(dropdown.root);
  return { root, dropdown };
}

/**
 * A player's row (UI.md "Player row"): the number on its lobby colour, its name, where it starts, and
 * its colour, tribe, control and team. A closed player's row has a dashed edge, a crossed number and a
 * line that says what it holds. Each change is one undo step; the name commits on Enter or when the
 * focus leaves it, and Esc puts back what the map holds.
 */
export function createSeatRow(ctx: PlayersContext, seat: Seat, events: SeatRowEvents): SeatRow {
  const own = ctx.words.players;
  const row = element('li', 'editor-seat');
  row.dataset.seat = String(seat);
  const head = element('div', 'editor-seat__head');
  const number = button('editor-seat__number');
  number.setAttribute(KEY_ATTRIBUTE, rowKey(seat, 'number'));
  number.addEventListener('click', () => events.select(seat, { reveal: true, centre: true }));
  const name = quietTextField(element('input', 'editor-seat__name'));
  name.type = 'text';
  name.spellcheck = false;
  name.setAttribute(KEY_ATTRIBUTE, rowKey(seat, 'name'));
  name.setAttribute('aria-label', formatMessage(own.row.nameLabel, { seat }));
  name.addEventListener('focus', () => events.select(seat, { reveal: false, centre: false }));
  const nameNote = createNote();
  name.addEventListener('change', () => {
    const typed = name.value.trim();
    // Spaces alone name nothing: an emptied field gives the player its colour name, a blank one is refused.
    const refused = typed === '' && name.value !== '' ? own.row.blankName : events.name(seat, typed);
    writeStored(name, refused === null ? typed : name.defaultValue);
    if (refused === null) setHidden(nameNote.element, true);
    else nameNote.say(refused);
  });
  name.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || name.value === name.defaultValue) return;
    event.stopPropagation();
    writeStored(name, name.defaultValue);
    name.select();
  });
  const start = button('editor-seat__start');
  start.addEventListener('click', () => events.select(seat, { reveal: true, centre: true }));
  const noStart = element('span', 'editor-seat__nostart');
  const place = button('on-button on-button--primary editor-seat__place');
  place.setAttribute(KEY_ATTRIBUTE, rowKey(seat, 'place'));
  place.addEventListener('click', () => events.place(seat));
  const remove = button('editor-players__remove editor-seat__remove', GLYPH.close);
  remove.setAttribute(KEY_ATTRIBUTE, rowKey(seat, 'remove'));
  const removeLabel = formatMessage(own.remove.label, { seat });
  remove.setAttribute('aria-label', removeLabel);
  setTip(remove, removeLabel);
  remove.addEventListener('click', () => events.remove(seat));

  const colour = pickField(rowKey(seat, 'colour'), formatMessage(own.row.colourLabel, { seat }), (id) => {
    const picked = MAP_PLAYER_COLORS.find((each) => each === id);
    const script = ctx.scope.script;
    if (picked !== undefined)
      ctx.commit(scriptEdit(playerStep('colour', { seat }), script, setColour(script, seat, picked)));
  });
  const tribe = pickField(rowKey(seat, 'tribe'), formatMessage(own.row.tribeLabel, { seat }), (id) =>
    changeTribe(id),
  );
  const control = pickField(rowKey(seat, 'control'), formatMessage(own.row.controlLabel, { seat }), (id) => {
    const choice = OFFERED_CONTROLS[ctx.read().kind].find((offered) => offered === id);
    if (choice !== undefined) events.control(seat, choice);
  });
  const team = createTeamPick(ctx, seat, rowKey(seat, 'team'));
  colour.root.classList.add('editor-seat__colour');
  head.append(number, name, colour.root, start, noStart, place, remove);
  const selects = element('div', 'editor-seat__selects');
  selects.append(tribe.root, control.root, team.element);
  const notice = noticeLine();
  const says = element('p', 'editor-note editor-seat__says');
  const closedLine = element('p', 'editor-seat__closed');
  row.append(head, nameNote.element, selects, notice.element, says, closedLine);
  nameNote.clearsOnLeaving(head);
  // A row the keyboard enters scrolls into view.
  row.addEventListener('focusin', () => row.scrollIntoView({ block: 'nearest' }));
  // A click on the row outside its controls selects it.
  row.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('button, input, .on-res-field') === null)
      events.select(seat, { reveal: true, centre: false });
  });

  /** The tribe changes as one undo step; beside it the row says which map bans moved with it and how
   *  many rules no longer lift them, since a rule lifts a ban for the tribe it names. */
  function changeTribe(next: string): void {
    const view = ctx.read();
    const held = view.script.seats.find((entry) => entry.seat === seat)?.tribe;
    if (held === undefined || held === next) return;
    const moved = view.script.start.permissions.filter(
      (row) => row.seat === seat && row.tribe === held && !row.allowed,
    );
    const stale = new Set(
      liftsOf(ctx.rules, seat)
        .filter((lift) => moved.some((row) => lifts(lift, row)))
        .map((lift) => lift.rule),
    ).size;
    const at = rowKey(seat, 'tribe');
    ctx.commit(scriptEdit(playerStep('tribe', { seat }), view.script, setTribe(view.script, seat, next)), at);
    const tag = bcp47Tag();
    const name = (slug: string) => contentName(ctx.words, ctx.choices, 'tribe', slug);
    if (moved.length > 0)
      ctx.tell(
        at,
        formatMessage(pluralForm(moved.length, own.row.bansMoved, tag), {
          count: moved.length,
          tribe: name(next),
        }),
      );
    if (stale > 0)
      ctx.tell(
        at,
        formatMessage(pluralForm(stale, own.row.liftsStale, tag), { count: stale, tribe: name(held) }),
      );
  }

  return {
    element: row,
    show(view, entry, selected) {
      const reads = seatControl(view.script, entry);
      const closed = reads === 'closed';
      const colourName = seatColourName(entry.colour);
      const chip = seatChipOf(entry.colour);
      setStyleVar(number, '--editor-seat-fill', chip.fill);
      setStyleVar(number, '--editor-seat-ink', chip.ink);
      write(number, String(seat));
      const numberTip = formatMessage(closed ? own.row.numberClosed : own.row.number, {
        seat,
        colour: colourName,
      });
      number.setAttribute('aria-label', numberTip);
      setTip(number, numberTip);
      setAttribute(row, 'aria-current', String(selected));
      setAttribute(row, 'data-closed', String(closed));

      const typed = typedName(view, entry);
      name.defaultValue = typed;
      showStored(name, typed);
      name.placeholder = formatMessage(own.row.namePlaceholder, { colour: colourName });

      // A start stands at its headquarters; a closed player is placed only once it is open.
      const held = view.starts.get(seat)?.headquarters;
      setHidden(start, held === undefined);
      setHidden(noStart, held !== undefined || !closed);
      setHidden(place, held !== undefined || closed);
      write(noStart, own.row.noStart);
      const armed = events.armed() === seat;
      write(place, armed ? own.start.armed : own.start.place);
      setAttribute(place, 'aria-pressed', String(armed));
      if (held !== undefined) {
        const at = { x: held.hx, y: held.hy };
        start.innerHTML = closed ? '' : GLYPH.check;
        start.append(formatMessage(closed ? own.row.startHidden : own.row.start, at));
        setTip(start, closed ? own.row.startHiddenTip : own.row.startTip);
      }

      const colourNames = messages().animation.playerColors;
      // The button shows the colour alone, as the number beside it does; the list names each.
      colour.dropdown.setEntries(
        MAP_PLAYER_COLORS.map((id, at) => {
          const wearer = view.script.seats.find((other) => other.seat !== seat && other.colour === id);
          return {
            id,
            label: colourNames[at] ?? id,
            short: '',
            image: swatchImage(seatChipOf(id).fill),
            ...(wearer === undefined
              ? {}
              : { detail: formatMessage(own.row.colourSwap, { seat: wearer.seat }) }),
          };
        }),
      );
      colour.dropdown.setActive(entry.colour);
      setTip(
        colour.root,
        `${formatMessage(own.row.colourLabel, { seat })}: ${colourNames[MAP_PLAYER_COLORS.indexOf(entry.colour)] ?? entry.colour}`,
      );

      const known = ctx.choices.tribes.map((choice) => ({ id: choice.slug, label: choice.name }));
      // A monster tribe stays; a tribe the game lacks may be changed to a civilization.
      const monster =
        !known.some((choice) => choice.id === entry.tribe) &&
        ctx.choices.name('tribe', entry.tribe) !== undefined;
      tribe.dropdown.setEntries(
        withHeld(known, entry.tribe, contentName(ctx.words, ctx.choices, 'tribe', entry.tribe)),
      );
      tribe.dropdown.setActive(entry.tribe);
      tribe.dropdown.setDisabled(monster);
      setTip(tribe.root, monster ? own.row.monsterTip : '');

      const offered = OFFERED_CONTROLS[view.kind].map((id) => ({
        id,
        label: controlName(ctx, id),
        detail: lobbyWords(own.controls.details[id]),
      }));
      control.dropdown.setEntries(withHeld(offered, reads, controlName(ctx, reads)));
      control.dropdown.setActive(reads);
      team.show(view);
      notice.show(
        [ctx.told(rowKey(seat, 'team')), ctx.told(rowKey(seat, 'tribe'))]
          .filter((text) => text !== '')
          .join(ctx.words.shell.sentenceJoint),
      );
      write(says, reads === 'closed' ? '' : lobbyWords(own.controls.says[reads]));
      setHidden(says, !selected || reads === 'closed');

      setHidden(closedLine, !closed);
      if (closed) {
        const count = view.holdings.get(seat)?.units ?? 0;
        const holds =
          count === 0
            ? ''
            : formatMessage(own.row.closedHolds, {
                objects: formatMessage(pluralForm(count, own.objects, bcp47Tag()), { count }),
              });
        const skirmish =
          view.kind === 'skirmish'
            ? formatMessage(own.row.closedSkirmish, { closed: own.controls.closed, room: own.controls.room })
            : '';
        closedLine.innerHTML = GLYPH.lock;
        closedLine.append(
          [own.row.closedLine, holds, skirmish]
            .filter((text) => text !== '')
            .join(ctx.words.shell.sentenceJoint),
        );
      }
    },
  };
}
