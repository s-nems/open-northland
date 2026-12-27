import type { EditorReturn } from '@open-northland/client-shell/address/editor-address';
import { targetSearch } from '@open-northland/client-shell/target-search';
import { playerSwatchHex } from '@open-northland/content/catalog/roster';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { isMultiplayerMapType } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { initialMapOptions } from '@open-northland/world/game/match/map-options';
import { mapOreYield } from '@open-northland/world/game/match/session-rules';
import { drawSessionSeed } from '@open-northland/world/game/match/session-url';
import type { LaunchEntry } from '../../../launch.js';
import { node } from '../dom.js';
import { mapItemLineup, seatStanceReader } from '../lineup/model.js';
import { type LineupRosterPart, lineupRoster, lineupTitle, relationLine } from '../lineup/view.js';
import { mapOptionsPanel } from '../lobby-controls/map-options.js';
import { mapModePanel } from '../lobby-controls/mode.js';
import { switchRow } from '../lobby-controls/switch-row.js';
import { createMapDetailsCard } from '../map-select/card.js';
import { menuMapTexts } from '../map-text.js';
import type { MenuScreen, MountedScreen } from '../model.js';
import { namedHead } from '../screen-head.js';
import { localSeatElements, vacantId, vacantLabel } from './local-seats.js';
import {
  initialLobbyState,
  type LobbyMemory,
  type LobbySlotRow,
  lobbySlotRows,
  lobbyStartEntry,
  localLobbyOptions,
  oreYieldAcrossMaps,
  startLeadingBack,
} from './model.js';
import { lobbyOptionsCard } from './options-card.js';
import {
  claimSeat,
  hasClaimableSeat,
  OBSERVER_SEAT,
  openSeats,
  type RosterState,
  setOpenSeats,
  setSlotColor,
  setSlotTribe,
  setVacantChoice,
  type VacantChoice,
  vacantChoices,
} from './roster-state.js';

/** The choice of the set-everyone dropdown that names it and sets nothing. */
const UNSET = '';

/** The lobby of `item`, a base map whose modes it offers to choose from; the chosen mode or the base is the
 *  played map the roster, the details card and the launch read. A start on the map `back` names leads
 *  back to the editor. */
export function lobbyScreen(
  item: MapSelectItem,
  open: (screen: MenuScreen) => void,
  memory: LobbyMemory,
  launch: LaunchEntry,
  back: EditorReturn | null,
): MountedScreen {
  const copy = messages().mainMenu;
  const lobby = copy.lobby;
  const { rosters } = memory;

  const section = node('section', 'main-menu__screen main-menu__lobby wide-screen');
  const head = namedHead(item.title, open, 'newGame');
  const body = node('div', 'main-menu__lobby-body');

  const main = node('div', 'main-menu__lobby-main');
  const bar = node('div', 'main-menu__lobby-bar');
  const list = node('div', 'main-menu__lobby-list');
  const tribesToggle = node('button', 'main-menu__fold main-menu__lobby-tribes');
  tribesToggle.type = 'button';
  const tribes = node('div', 'main-menu__lobby-list');
  const observer = switchRow(lobby.observerName, () => {
    if (state.seat === OBSERVER_SEAT) update({ ...state, seat: seatBefore });
    else {
      seatBefore = state.seat;
      pickerSlot = null;
      update(claimSeat(state, OBSERVER_SEAT));
    }
  });
  observer.row.classList.add('main-menu__lobby-observer');
  observer.row.title = lobby.observerDetail;
  main.append(bar, list, tribesToggle, tribes, observer.row);

  // Swapping the map goes through the header back button or Esc, so the card carries no actions here.
  const keptMode = memory.modes.get(item.id);
  let played = item.modes.find((mode) => mode.id === keptMode?.id) ?? item;
  // The lobby hides the description, so the card's language menu only sets what the mission book reads in.
  const mapTexts = menuMapTexts(() => showPlayed());
  const side = node('aside', 'main-menu__lobby-side');
  const scroll = node('div', 'main-menu__lobby-side-scroll');
  const card = createMapDetailsCard({ language: mapTexts.language });
  /** The card of the map played alone: its modes' labels are not what is about to start. */
  const showPlayed = (): void => card.show({ ...played, modes: [] });
  showPlayed();

  const kept = memory.options.get(item.id);
  const options = kept ?? localLobbyOptions(new URLSearchParams(window.location.search), item.types);
  memory.options.set(item.id, options);
  // The player's own ore richness, given back when a mode that brings its own is turned off.
  let ownOreYield = keptMode === undefined ? options.oreYield : keptMode.ownOreYield;
  if (kept === undefined) options.oreYield ??= mapOreYield(item.roomDefaults);
  let players = played.players;
  let lineup = mapItemLineup(played, players);
  let stance = seatStanceReader(played.relations);
  // A mode is a map of its own with its own seats, so each keeps its own roster.
  const rosterKey = (): string => played.id;

  const mapOptions = mapOptionsPanel((choices) => {
    options.mapOptions = choices;
  });
  /** The options of the map played, each at what was picked before where the map offers it. */
  const showMapOptions = (): void => {
    options.mapOptions = initialMapOptions(played.options, options.mapOptions);
    mapOptions.update(played, options.mapOptions, false);
  };
  showMapOptions();

  const start = node('button', 'main-menu__primary main-menu__lobby-start', lobby.start);
  start.type = 'button';
  const modePanel = mapModePanel(item, played, (mode) => {
    const next = mode ?? item;
    const ore = oreYieldAcrossMaps(played, next, { oreYield: options.oreYield, own: ownOreYield });
    options.oreYield = ore.oreYield;
    ownOreYield = ore.own;
    played = next;
    memory.modes.set(item.id, { id: next.id, ownOreYield });
    optionsCard.paint();
    showMapOptions();
    showPlayed();
    players = played.players;
    lineup = mapItemLineup(played, players);
    stance = seatStanceReader(played.relations);
    pickerSlot = null;
    const roster = rosters.get(rosterKey()) ?? initialLobbyState(players, played.types);
    seatBefore = playedSeat(roster);
    update(roster);
  });
  const optionsCard = lobbyOptionsCard(options, isMultiplayerMapType(item.types), {
    modePanel,
    standardOreYield: () => mapOreYield(played.roomDefaults),
  });
  scroll.append(card.root, mapOptions.root, optionsCard.element);
  const foot = node('div', 'main-menu__lobby-launch');
  foot.append(start);
  side.classList.toggle('has-mode-panel', modePanel !== null);
  side.append(scroll, foot);

  body.append(main, side);
  section.append(head, body);

  // Roster state is kept per map and mode, so a switch and back keeps the seats.
  let state = rosters.get(rosterKey()) ?? initialLobbyState(players, played.types);
  rosters.set(rosterKey(), state);
  /** The seat `roster` plays, for an observer the one the map offers first. */
  const playedSeat = (roster: RosterState): RosterState['seat'] =>
    roster.seat === OBSERVER_SEAT ? initialLobbyState(players, played.types).seat : roster.seat;
  /** The seat of the map played that an observer gets back. */
  let seatBefore = playedSeat(state);
  let pickerSlot: number | null = null;
  let tribesOpen = false;
  /** Focus key restored after the next re-render when the focused control goes away. */
  let refocus: string | null = null;

  const gateStart = (): void => {
    const gated = hasClaimableSeat(players) && state.seat === null;
    start.disabled = gated;
    start.title = gated ? lobby.startNeedsSeat : '';
  };
  const update = (next: RosterState): void => {
    state = next;
    rosters.set(rosterKey(), next);
    renderSeats();
    gateStart();
  };
  tribesToggle.addEventListener('click', () => {
    tribesOpen = !tribesOpen;
    // A palette folded away with its seat would still take the next Esc.
    pickerSlot = null;
    renderSeats();
  });

  /** One dropdown that sets every open seat at once; null where fewer than two are open to it. */
  const everyoneControl = (): HTMLElement | null => {
    const seats = openSeats(state, players);
    const choices = new Map<string, VacantChoice>();
    for (const slot of seats) for (const choice of vacantChoices(slot)) choices.set(vacantId(choice), choice);
    if (seats.length < 2 || choices.size < 2) return null;
    const control = dropdownControl({
      label: lobby.setEveryone,
      className: 'main-menu__dropdown',
      entries: [
        { id: UNSET, label: lobby.setEveryone, disabled: true },
        ...[...choices].map(([id, choice]) => ({ id, label: vacantLabel(choice) })),
      ],
      active: UNSET,
      onPick: (id) => {
        const choice = choices.get(id);
        if (choice !== undefined) update(setOpenSeats(state, players, choice));
      },
    });
    control.root.classList.add('main-menu__lobby-everyone');
    control.button.dataset.focus = 'everyone';
    return control.root;
  };

  const renderSeats = (): void => {
    // replaceChildren drops keyboard focus to <body>, so focus returns to the rebuilt control
    // carrying the same data-focus key.
    const focused = document.activeElement;
    const key = refocus ?? (focused instanceof HTMLElement ? (focused.dataset.focus ?? null) : null);
    refocus = null;
    const seats = localSeatElements(played, state, pickerSlot, {
      togglePicker(player) {
        pickerSlot = pickerSlot === player ? null : player;
        renderSeats();
      },
      pickColor(player, color) {
        const next = setSlotColor(state, player, color);
        pickerSlot = null;
        refocus = `chip:${player}`;
        if (next !== null) update(next);
        else renderSeats();
      },
      setVacant(player, choice) {
        update(setVacantChoice(state, player, choice));
      },
      pickTribe(player, tribe) {
        update(setSlotTribe(state, player, tribe));
      },
      claim(player) {
        pickerSlot = null;
        refocus = `chip:${player}`;
        update(claimSeat(state, player));
      },
    });
    const slotRows = lobbySlotRows(players, state);
    const byPlayer = new Map(slotRows.map((row) => [row.slot.player, row]));
    const listed = slotRows.map((row) => ({ player: row.slot.player, color: row.colorId }));
    const own: LobbySlotRow[] = [];
    const people: HTMLElement[] = [];
    const mapOwn: HTMLElement[] = [];
    // A group of the map's own seats alone has nothing a player must set, so it stays folded.
    for (const group of rosterGroups(lineup, slotRows)) {
      const rows = group.flatMap((part): HTMLElement[] => {
        if (part.kind === 'title') return [lineupTitle(part)];
        const row = byPlayer.get(part.player);
        if (row === undefined) return [];
        const relations = part.ownRelations ? relationLine(part.player, listed, stance) : null;
        return [seats.row(row, relations), ...(pickerSlot === part.player ? [seats.picker(row)] : [])];
      });
      const members = group.flatMap((part) =>
        part.kind === 'seat' ? (byPlayer.get(part.player) ?? []) : [],
      );
      if (members.some((row) => row.kind !== 'scenario')) people.push(...rows);
      else {
        mapOwn.push(...rows);
        own.push(...members);
      }
    }
    list.replaceChildren(...people);
    tribes.replaceChildren(...(tribesOpen ? mapOwn : []));
    tribes.hidden = !tribesOpen || own.length === 0;
    tribesToggle.hidden = own.length === 0;
    tribesToggle.setAttribute('aria-expanded', String(tribesOpen));
    const dots = own.map(({ colorId }) => {
      const dot = node('span', 'main-menu__lobby-tribe-dot');
      dot.style.background = playerSwatchHex(colorId);
      return dot;
    });
    tribesToggle.replaceChildren(formatMessage(lobby.mapTribes, { count: own.length }), ...dots);
    const everyone = everyoneControl();
    bar.replaceChildren(
      node('h2', 'main-menu__lobby-heading', copy.mapSelect.traitCaptions.players),
      ...(everyone === null ? [] : [everyone]),
    );
    observer.paint(state.seat === OBSERVER_SEAT, false);
    if (key !== null) {
      const again = section.querySelector<HTMLElement>(`[data-focus="${key}"]`);
      if (again !== null && !(again instanceof HTMLButtonElement && again.disabled)) again.focus();
    }
  };
  renderSeats();
  gateStart();

  // Capture phase: Esc closes an open colour picker before the menu shell reads it as
  // back-navigation. A window open over the seats takes its own Esc.
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.target instanceof Element && event.target.closest('[aria-modal="true"]') !== null) return;
    if (event.key === 'Escape' && pickerSlot !== null) {
      event.stopPropagation();
      refocus = `chip:${pickerSlot}`;
      pickerSlot = null;
      renderSeats();
    }
  };
  window.addEventListener('keydown', onKeydown, true);

  start.addEventListener('click', () => {
    if (start.disabled) return;
    const entry = lobbyStartEntry(played.id, state, players, options, drawSessionSeed());
    launch(targetSearch(startLeadingBack(entry, played.id, back)));
  });

  return {
    element: section,
    dispose: () => {
      window.removeEventListener('keydown', onKeydown, true);
      optionsCard.dispose();
      mapTexts.dispose();
    },
  };
}

/** The roster's parts by the group that shows them together: a lineup group under its title, or without a
 *  lineup the seats a person may take before those of the map's script. */
function rosterGroups(
  lineup: ReturnType<typeof mapItemLineup>,
  rows: readonly LobbySlotRow[],
): readonly (readonly LineupRosterPart[])[] {
  const parts = lineupRoster(
    lineup,
    rows.map(({ slot }) => slot.player),
  );
  if (lineup === null) {
    const scripted = new Set(rows.flatMap(({ kind, slot }) => (kind === 'scenario' ? slot.player : [])));
    const isScripted = (part: LineupRosterPart): boolean => part.kind === 'seat' && scripted.has(part.player);
    return [parts.filter((part) => !isScripted(part)), parts.filter(isScripted)];
  }
  const groups: LineupRosterPart[][] = [];
  for (const part of parts) {
    const last = groups.at(-1);
    if (part.kind === 'title' || last === undefined) groups.push([part]);
    else last.push(part);
  }
  return groups;
}
