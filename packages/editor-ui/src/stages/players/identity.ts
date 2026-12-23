import type { Seat } from '@open-northland/data';
import { keptPeople, PLAYER_COLOR_NAMES } from '@open-northland/data';
import {
  isBlankPlan,
  MONSTER_CONTROLS,
  OFFERED_CONTROLS,
  playerStep,
  type ReopenedType,
  type RoomOffers,
  reopenSeat,
  roomOffers,
  scriptEdit,
  seatControl,
  setColor,
  setControl,
  setPeople,
  setRoomOffers,
  setSeatName,
  shownControl,
  type WrittenControl,
} from '@open-northland/editor/players';
import { bcp47Tag, countText, formatMessage, messages } from '@open-northland/i18n';
import type { ScriptDocument } from '@open-northland/map-format';
import { element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { createSwitch } from '@open-northland/ui/parts/switch';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { createColourPick } from '../../controls/colour-palette.js';
import { KEY_ATTRIBUTE } from '../../controls/control-key.js';
import { createNote, noteLine } from '../../controls/note.js';
import { showStored, takeBackOnEscape, writeStored } from '../../controls/stored-text.js';
import { joinSentences } from '../../i18n/index.js';
import { type SeatColor, seatChipOf, seatColourName, seatNaming, seatText } from '../../shell/seat-ink.js';
import { contentName, controlName } from '../../units/names.js';
import { lifts, liftsOf } from './bans.js';
import { noticeLine, type PlayersContext, switchRow, withHeld } from './context.js';
import { rowKey } from './seat-row.js';
import { createTeamPick } from './team-pick.js';
import { type PlayersView, typedName } from './view.js';

type SeatEntry = ScriptDocument['seats'][number];

/** Who a player is: its name, colour, tribe, control and team. */
export interface Identity {
  readonly element: HTMLElement;
  show(view: PlayersView, entry: SeatEntry): void;
  /** „Otwórz gracza”: `seat` plays again as it did before it was closed this session. */
  reopen(seat: Seat): void;
  /** What „Otwórz gracza” gives `seat` back. */
  reopensAs(seat: Seat): ReopenedType;
  /** The colour palette's popover while it is open. */
  popover(): { close(): void } | null;
  dispose(): void;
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

/** A dropdown of the game's look in its field; its label and its button's key follow the player shown. */
function pickField(onPick: (id: string) => void) {
  const dropdown = dropdownControl<string>({
    label: '',
    className: 'on-res-select',
    entries: [],
    active: '',
    onPick,
  });
  const root = element('span', 'on-res-field editor-players__select');
  root.append(dropdown.root);
  return { root, dropdown };
}

/** A control under its name on one line of the form, with what is said about it under the control. */
function formLine(name: string, control: HTMLElement, ...said: HTMLElement[]): HTMLElement {
  const line = element('div', 'editor-players__field');
  const caption = element('span', 'editor-players__fieldname');
  write(caption, name);
  const value = element('div', 'editor-players__fieldvalue');
  value.append(control, ...said);
  line.append(caption, value);
  return line;
}

/** Who the shown player is: name, lobby colour, tribe, control and team, each change one undo step. The
 *  name commits on Enter or when the focus leaves it; Esc puts back what the map holds. `events.plan`
 *  runs once „AI mapy”, the control that takes a plan, is chosen. */
export function createIdentity(
  ctx: PlayersContext,
  frame: () => HTMLElement,
  events: { plan(seat: Seat): void },
): Identity {
  const own = ctx.words.players;
  const lobby = messages().mainMenu.lobby;
  const root = element('section', 'editor-players__identity');
  const undo = { label: ctx.words.shell.undo, run: () => ctx.undo(), undoesStep: true } as const;
  /** The type each player had when it was closed this session, which „Otwórz gracza” gives back. */
  const beforeClosing = new Map<Seat, ReopenedType>();
  let shown: Seat | null = null;
  /** The shown seat's control, keyed as that seat's. */
  const keyed = (control: HTMLElement, part: Parameters<typeof rowKey>[1], seat: Seat): void =>
    control.setAttribute(KEY_ATTRIBUTE, rowKey(seat, part));

  const name = quietTextField(element('input', 'editor-textfield editor-players__name'));
  name.type = 'text';
  name.spellcheck = false;
  const nameNote = createNote();
  name.addEventListener('change', () => {
    if (shown === null) return;
    const typed = name.value.trim();
    // Spaces alone name nothing: an emptied field gives the player its colour name, a blank one is refused.
    const refused = typed === '' && name.value !== '' ? own.row.blankName : rename(shown, typed);
    writeStored(name, refused === null ? typed : name.defaultValue);
    if (refused === null) setHidden(nameNote.element, true);
    else nameNote.say(refused);
  });
  takeBackOnEscape(name, () => name.defaultValue);

  const colour = createColourPick<SeatColor>(frame, own.identity.colour, (picked) => {
    const script = ctx.scope.script;
    if (shown !== null)
      ctx.commit(scriptEdit(playerStep('color', { seat: shown }), script, setColor(script, shown, picked)));
  });
  const tribe = pickField((id) => {
    if (shown !== null) changeTribe(shown, id);
  });
  const tribeNotice = noticeLine();
  const control = pickField((id) => {
    const choice = OFFERED_CONTROLS[ctx.read().kind].find((offered) => offered === id);
    if (choice !== undefined && shown !== null) changeControl(shown, choice);
  });
  const free = own.controls.free;
  /** What the room may do with a seat a person may take that nobody takes, one switch each, what the
   *  lobby shows for it in its tooltip. */
  const offerSwitch = (part: keyof RoomOffers, name: string, tip: string) => {
    const toggle = createSwitch(name, tip, (on) => {
      if (shown !== null) changeOffers(shown, part, on);
    });
    const { row } = switchRow(name, '', toggle.element);
    setTip(row, tip);
    return { toggle, row };
  };
  const offerComputer = offerSwitch('computer', free.computer, lobbyWords(free.computerNote));
  const offerEmpty = offerSwitch('empty', free.empty, lobbyWords(free.emptyNote));
  const offerIdle = offerSwitch(
    'idle',
    free.idle,
    joinSentences(ctx.words.shell, [lobbyWords(free.idleNote), free.idleKept]),
  );
  // „Gdy nikt go nie zajmie:” leads the room's switches.
  const offers = element('div', 'editor-players__roomoffers');
  offers.append(noteLine(own.controls.says.room), offerComputer.row, offerEmpty.row, offerIdle.row);
  const teamHolder = element('span', 'editor-players__teamholder');
  const teamNotice = noticeLine();
  /** The team select of each seat shown this session, which keeps its key. */
  const teams = new Map<Seat, ReturnType<typeof createTeamPick>>();
  const nameLine = formLine(own.identity.name, name, nameNote.element);
  nameNote.clearsOnLeaving(nameLine);
  root.append(
    nameLine,
    formLine(own.identity.colour, colour.element),
    formLine(own.identity.tribe, tribe.root, tribeNotice.element),
    formLine(own.identity.control, control.root, offers),
    formLine(own.identity.team, teamHolder, teamNotice.element),
  );

  function rename(seat: Seat, typed: string): string | null {
    const edit = setSeatName(ctx.model, ctx.scope.subMap, seat, typed);
    if (edit.refused !== null) return ctx.words.shell.noFreeId;
    ctx.commit(edit);
    return null;
  }

  /** The tribe changes as one undo step; beside it the form says which map bans moved with it and how
   *  many rules no longer lift them, since a rule that names a tribe lifts a ban for that tribe, and
   *  that a monster people's player went to the map's plan. */
  function changeTribe(seat: Seat, next: string): void {
    const view = ctx.read();
    const held = view.script.seats.find((entry) => entry.seat === seat)?.tribe;
    if (held === undefined || held === next) return;
    // A ban that names no people is of the seat's own, and so is a lift that names none. Such a ban
    // follows the seat to a people and names the one it was of otherwise.
    const follows = keptPeople(ctx.choices.played, held, next) === undefined;
    const moved = follows
      ? view.script.start.bans.filter((row) => row.seat === seat && row.tribe === undefined)
      : [];
    const stale = new Set(
      liftsOf(ctx.rules, seat)
        .filter((lift) => lift.tribe !== undefined && moved.some((row) => lifts(lift, row, held)))
        .map((lift) => lift.rule),
    ).size;
    const at = rowKey(seat, 'tribe');
    const change = setPeople(view.script, view.kind, seat, next, {
      isMonster: ctx.choices.isMonster,
      people: ctx.choices.played,
    });
    ctx.commit(scriptEdit(playerStep('tribe', { seat }), view.script, change.script), at);
    if (change.toPlan) ctx.tell(at, lobbyWords(own.monster.toPlan));
    const tag = bcp47Tag();
    const named = (slug: string) => contentName(ctx.words, ctx.choices, 'tribe', slug);
    if (moved.length > 0)
      ctx.tell(at, countText(own.row.bansMoved, moved.length, tag, { tribe: named(next) }));
    if (stale > 0) ctx.tell(at, countText(own.row.liftsStale, stale, tag, { tribe: named(held) }));
  }

  /** Who plays `seat` changes as one undo step; the toast says what else the change did. */
  function changeControl(seat: Seat, next: WrittenControl): void {
    const view = ctx.read();
    const entry = view.script.seats.find((row) => row.seat === seat);
    // A skirmish's person's seat shows as the room's choice already: picking it keeps the room's offers.
    if (entry === undefined || shownControl(view.script, view.kind, entry) === next) return;
    const change = setControl(view.script, view.kind, seat, next);
    if (change.script === view.script) return;
    ctx.commit(scriptEdit(playerStep('control', { seat }), view.script, change.script));
    if (next === 'closed' && entry.control !== 'none') beforeClosing.set(seat, entry.control);
    const after = ctx.read();
    const player = seatText(ctx.words.shell, seat, seatNaming(after, seat), 'start');
    // What else the change did, each undone with it.
    const alsoDid = [
      ...(change.removedPlan !== null && !isBlankPlan(change.removedPlan)
        ? [formatMessage(own.toasts.planRemoved, { player, computer: lobby.vacantComputer })]
        : []),
      ...demotedWords(change.demoted),
    ];
    if (alsoDid.length > 0) ctx.toast(joinSentences(ctx.words.shell, alsoDid), undo);
    else if (next === 'closed') ctx.toast(formatMessage(own.toasts.closed, { player }));
    // „AI mapy” is the computer with a plan: choosing it opens the plan.
    if (next === 'mapAi') events.plan(seat);
  }

  /** Whether the room may give `seat` `part` when nobody takes it changes as one undo step. */
  function changeOffers(seat: Seat, part: keyof RoomOffers, on: boolean): void {
    const view = ctx.read();
    const entry = view.script.seats.find((row) => row.seat === seat);
    const held = entry === undefined ? null : roomOffers(view.script, entry);
    if (held === null) return;
    const next = setRoomOffers(view.script, seat, { ...held, [part]: on });
    ctx.commit(scriptEdit(playerStep('roomOffers', { seat }), view.script, next), rowKey(seat, part));
  }

  /** A scenario keeps one person: words naming each player a new person's seat turned over to the
   *  computer, and what it reads as now. */
  function demotedWords(seats: readonly Seat[]): string[] {
    const view = ctx.read();
    return seats.map((seat) => {
      const entry = view.script.seats.find((row) => row.seat === seat);
      const reads = entry === undefined ? 'computer' : seatControl(view.script, entry);
      return formatMessage(own.toasts.demoted, {
        player: seatText(ctx.words.shell, seat, seatNaming(view, seat), 'start'),
        control: controlName(ctx, reads),
      });
    });
  }

  const reopensAs = (seat: Seat): ReopenedType => beforeClosing.get(seat) ?? 'computer';

  return {
    element: root,
    reopensAs,
    popover: () => colour.popover(),
    dispose: () => colour.dispose(),
    reopen(seat) {
      const view = ctx.read();
      const change = reopenSeat(view.script, view.kind, seat, reopensAs(seat));
      if (change.script === view.script) return;
      ctx.commit(scriptEdit(playerStep('control', { seat }), view.script, change.script));
      if (change.demoted.length > 0) {
        ctx.toast(joinSentences(ctx.words.shell, demotedWords(change.demoted)), undo);
        return;
      }
      // In place of the toast that said it was closed.
      const after = ctx.read();
      const entry = after.script.seats.find((row) => row.seat === seat);
      const reads = entry === undefined ? 'computer' : seatControl(after.script, entry);
      ctx.toast(
        formatMessage(own.toasts.reopened, {
          player: seatText(ctx.words.shell, seat, seatNaming(after, seat), 'start'),
          control: controlName(ctx, reads),
        }),
      );
    },
    show(view, entry) {
      const { seat } = entry;
      // What was typed or refused for the player shown before is not this one's.
      const another = shown !== seat;
      shown = seat;
      const reads = shownControl(view.script, view.kind, entry);
      const colourName = seatColourName(entry.color);

      keyed(name, 'name', seat);
      name.setAttribute('aria-label', formatMessage(own.row.nameLabel, { seat }));
      const typed = typedName(view, entry);
      name.defaultValue = typed;
      if (another) {
        writeStored(name, typed);
        setHidden(nameNote.element, true);
      } else showStored(name, typed);
      name.placeholder = formatMessage(own.row.namePlaceholder, { colour: colourName });

      const colourNames = messages().animation.playerColors;
      colour.show(
        PLAYER_COLOR_NAMES.map((id, at) => {
          const wearers = view.script.seats
            .filter((other) => other.seat !== seat && other.color === id)
            .map((other) => other.seat);
          const named = colourNames[at] ?? id;
          const [first] = wearers;
          if (first === undefined) return { id, ...seatChipOf(id), name: named };
          // Information only: several players may share a colour. The swatch holds the lowest number.
          const worn = countText(own.row.colourWorn, wearers.length, bcp47Tag(), {
            seats: wearers.join(', '),
          });
          return {
            id,
            ...seatChipOf(id),
            name: `${named} (${worn})`,
            mark: wearers.length === 1 ? String(first) : `${first}+`,
          };
        }),
        entry.color,
        formatMessage(own.row.colourLabel, { seat }),
        rowKey(seat, 'colour'),
      );

      // The monster peoples follow the civilizations, each saying that only the map's plan plays it.
      const peoples = [
        ...ctx.choices.tribes.map((choice) => ({ id: choice.slug, label: choice.name })),
        ...ctx.choices.monsterPeoples
          .filter((choice) => ctx.choices.isMonster(choice.tribe))
          .map((choice) => ({ id: choice.tribe, label: choice.name, detail: own.monster.detail })),
      ];
      const monster = ctx.choices.isMonster(entry.tribe);
      keyed(tribe.dropdown.button, 'tribe', seat);
      tribe.dropdown.button.setAttribute('aria-label', formatMessage(own.row.tribeLabel, { seat }));
      tribe.dropdown.setEntries(
        withHeld(peoples, entry.tribe, contentName(ctx.words, ctx.choices, 'tribe', entry.tribe)),
      );
      tribe.dropdown.setActive(entry.tribe);
      setTip(
        tribe.dropdown.button,
        monster ? lobbyWords(own.monster.note) : view.kind === 'skirmish' ? own.skirmishTribe : '',
      );
      tribeNotice.show(ctx.told(rowKey(seat, 'tribe')));

      const controls = monster ? MONSTER_CONTROLS : OFFERED_CONTROLS[view.kind];
      const offered = controls.map((id) => ({
        id,
        label: controlName(ctx, id),
        detail: lobbyWords(own.controls.details[id]),
      }));
      keyed(control.dropdown.button, 'control', seat);
      control.dropdown.button.setAttribute('aria-label', formatMessage(own.row.controlLabel, { seat }));
      control.dropdown.setEntries(withHeld(offered, reads, controlName(ctx, reads)));
      control.dropdown.setActive(reads);
      // The room's choice says it above its switches; every other control says it in its tooltip.
      setTip(
        control.dropdown.button,
        reads === 'closed' || reads === 'room' ? '' : lobbyWords(own.controls.says[reads]),
      );
      const room = reads === 'room' ? roomOffers(view.script, entry) : null;
      setHidden(offers, room === null);
      keyed(offerComputer.toggle.element, 'computer', seat);
      keyed(offerEmpty.toggle.element, 'empty', seat);
      keyed(offerIdle.toggle.element, 'idle', seat);
      offerComputer.toggle.update(room?.computer === true, room !== null);
      offerEmpty.toggle.update(room?.empty === true, room !== null);
      // Idle is the only thing left to a seat neither the computer plays nor the room leaves out.
      offerIdle.toggle.update(room?.idle === true, room !== null && (room.computer || room.empty));

      const team = teams.get(seat) ?? createTeamPick(ctx, seat, rowKey(seat, 'team'));
      teams.set(seat, team);
      if (teamHolder.firstChild !== team.element) teamHolder.replaceChildren(team.element);
      team.show(view);
      teamNotice.show(ctx.told(rowKey(seat, 'team')));
    },
  };
}
