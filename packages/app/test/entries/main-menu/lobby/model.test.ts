import { editorReturnOf } from '@open-northland/client-shell/address/editor-address';
import { mapItem } from '@open-northland/content/map-source/listing';
import { MAP_TYPE, type MapsIndexPlayerSlot, WEREWOLF_TRIBE } from '@open-northland/data';
import { STANDARD_CUSTOM_RULES } from '@open-northland/lockstep';
import { mapOreYield } from '@open-northland/world/game/match/session-rules';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { describe, expect, it } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import {
  initialLobbyMemory,
  initialLobbyState,
  listStartEntry,
  lobbySession,
  lobbySlotRows,
  lobbyStartEntry,
  localLobbyOptions,
  oreYieldAcrossMaps,
  startLeadingBack,
  startsFromList,
} from '../../../../src/entries/main-menu/lobby/model.js';
import {
  claimSeat,
  initialRosterState,
  type RosterState,
  setSlotColor,
  setSlotDifficulty,
  setSlotTribe,
  setVacantMode,
} from '../../../../src/entries/main-menu/lobby/roster-state.js';

/** `TRIBE_TYPE_HUMAN_*` codes the rosters below name. */
const VIKING = 1;
const SARACEN = 4;
const SKIRMISH = [MAP_TYPE.MULTI_PLAYER_FREE];

function slot(player: number, over: Partial<MapsIndexPlayerSlot> = {}): MapsIndexPlayerSlot {
  return {
    player,
    type: 'ai',
    tribeId: VIKING,
    colorId: player,
    claimable: false,
    hidden: false,
    aiAllowed: true,
    noneAllowed: true,
    hasComputerControl: true,
    ...over,
  };
}

describe('initialLobbyState', () => {
  it('pre-seats the first claimable listed slot, skipping hidden ones', () => {
    const players = [slot(0, { claimable: true, hidden: true }), slot(1), slot(2, { claimable: true })];
    expect(initialLobbyState(players, SKIRMISH).seat).toBe(2);
  });
});

describe('oreYieldAcrossMaps', () => {
  const BASE = {};
  const MODE = { roomDefaults: { oreYield: 3 } } as const;
  const PLAYER_CHOICE = 5;

  it('takes the mode default when a mode turns on, and gives the player choice back when it turns off', () => {
    const on = oreYieldAcrossMaps(BASE, MODE, { oreYield: PLAYER_CHOICE, own: null });
    expect(on).toEqual({ oreYield: 3, own: PLAYER_CHOICE });
    expect(oreYieldAcrossMaps(MODE, BASE, on)).toEqual({ oreYield: PLAYER_CHOICE, own: PLAYER_CHOICE });
  });
});

describe('lobbySlotRows', () => {
  const players = [
    slot(0, { claimable: true, type: 'human' }),
    slot(1, { name: { pol: 'Jarl Sigurd' } }),
    slot(2, { claimable: true }),
    slot(3, { hidden: true }),
  ];

  it('classifies the claimed seat, locked scenario slots and open seats; hidden slots drop', () => {
    const rows = lobbySlotRows(players, initialLobbyState(players, SKIRMISH));
    expect(rows.map((row) => row.kind)).toEqual(['yours', 'scenario', 'open']);
    expect(rows.map((row) => row.slot.player)).toEqual([0, 1, 2]);
  });

  it('offers a civilization pick on every civilization seat and none on a monster seat', () => {
    const roster = [...players, slot(4, { tribeId: WEREWOLF_TRIBE })];
    const rows = lobbySlotRows(roster, setSlotTribe(initialLobbyState(roster, SKIRMISH), 1, SARACEN));
    expect(rows.map((row) => row.offersTribe)).toEqual([true, true, true, false]);
    expect(rows.map((row) => row.tribe)).toEqual([VIKING, SARACEN, VIKING, WEREWOLF_TRIBE]);
  });
});

describe('initialLobbyOptions', () => {
  it('plays a single-player map on the classic map, keeping the carried fog of war', () => {
    // A known-terrain map would preview the authored map; a multiplayer map keeps the carried pick.
    const carried = new URLSearchParams('fog=recon-fow');
    expect(localLobbyOptions(carried, [MAP_TYPE.SINGLE_PLAYER_FREE]).fog).toBe('classic-fow');
    expect(localLobbyOptions(new URLSearchParams('fog=recon'), []).fog).toBe('classic');
    expect(localLobbyOptions(carried, [MAP_TYPE.MULTI_PLAYER_FREE]).fog).toBe('recon-fow');
  });
});

const SEED = 42;
const OPTIONS = {
  fog: 'classic',
  professionProgression: true,
  settlerNeeds: true,
  weather: 'winter',
  dayNight: 'map',
  alliedVision: true,
  peace: null,
  storageCapacity: null,
  basicYield: null,
  oreYield: null,
  papers: true,
  custom: STANDARD_CUSTOM_RULES,
} as const;

/** The offered seats the launched session declares as AI, which is what `?computer=` carries. */
function computerSeatsOfLobby(state: RosterState, players: readonly MapsIndexPlayerSlot[]): number[] {
  return lobbySession('zatoka', state, players, OPTIONS, SEED)
    .seats.filter(
      (seat) => seat.mode === 'computer' && players.some((p) => p.player === seat.player && p.claimable),
    )
    .map((seat) => seat.player);
}

describe('lobbySession', () => {
  const players = [
    slot(0, { claimable: true, type: 'human', colorId: 7 }),
    slot(1, { claimable: true, type: 'human', colorId: 4 }),
    slot(2, { colorId: 9 }),
  ];

  it('falls back to the default seat on an unclaimed roster, with no offered seat auto-playing', () => {
    // An all-AI roster offers nothing to claim, so Start is not gated on one; the launched game plays
    // the fallback seat, and the descriptor has to say so or it would not survive its own URL. The
    // map's own computer seat (slot 2) plays regardless.
    const state = initialRosterState(players, SKIRMISH);
    const session = lobbySession('zatoka', state, players, OPTIONS, SEED);
    expect(session.localSeat).toBe(0);
    expect(session.seats.map((seat) => seat.mode)).toEqual(['human', 'idle', 'map-ai']);
    expect(computerSeatsOfLobby(state, players)).toEqual([]);
  });

  it('plays the claimed seat as the person and never lists it as AI', () => {
    const state = claimSeat(initialRosterState(players, SKIRMISH), 1);
    const session = lobbySession('zatoka', state, players, OPTIONS, SEED);
    expect(session.localSeat).toBe(1);
    expect(session.seats.map((seat) => seat.mode)).toEqual(['computer', 'human', 'map-ai']);
  });

  it('round-trips an offered None choice without removing locked or forbidden seats', () => {
    const lobby = [
      slot(0, { claimable: true, type: 'human' }),
      slot(1, { claimable: true, noneAllowed: true }),
      slot(2, { claimable: true, noneAllowed: false }),
      slot(3, { claimable: false, noneAllowed: true }),
    ];
    let state = claimSeat(initialRosterState(lobby, SKIRMISH), 0);
    for (const player of [1, 2, 3]) state = setVacantMode(state, player, 'absent');
    const session = lobbySession('zatoka', state, lobby, OPTIONS, SEED);
    expect(session.seats.map((seat) => seat.mode)).toEqual(['human', 'absent', 'computer', 'map-ai']);
    const entry = new URLSearchParams(lobbyStartEntry('zatoka', state, lobby, OPTIONS, SEED));
    expect(entry.get('absent')).toBe('1');
    expect(mapSession(entry, lobby)).toEqual(session);
    expect(lobbySession('zatoka', claimSeat(state, 1), lobby, OPTIONS, SEED).seats[1]?.mode).toBe('human');
  });

  it('carries a recoloured slot and leaves an authored colour alone', () => {
    const recoloured = setSlotColor(claimSeat(initialRosterState(players, SKIRMISH), 0), 2, 3);
    expect(recoloured).not.toBeNull();
    const session = lobbySession(
      'zatoka',
      recoloured ?? initialRosterState(players, SKIRMISH),
      players,
      OPTIONS,
      SEED,
    );
    expect(session.seats.map((seat) => seat.color)).toEqual([7, 4, 3]);
    expect(
      new URLSearchParams(
        lobbyStartEntry(
          'zatoka',
          recoloured ?? initialRosterState(players, SKIRMISH),
          players,
          OPTIONS,
          SEED,
        ),
      ).get('colors'),
    ).toBe('2:3');
  });
});

describe('a start from the editor', () => {
  const players = [slot(0, { claimable: true, type: 'human' }), slot(1)];
  const back = { mapId: 'zatoka', stage: 'rules', subMap: null };
  const startOn = (mapId: string): string =>
    lobbyStartEntry(mapId, claimSeat(initialRosterState(players, SKIRMISH), 0), players, OPTIONS, SEED);

  it('leads the match on the edited map back to the editor, and plays the same session', () => {
    const entry = new URLSearchParams(startLeadingBack(startOn('zatoka'), 'zatoka', back).slice(1));
    expect(editorReturnOf(entry)).toEqual(back);
    expect(mapSession(entry, players)).toEqual(mapSession(new URLSearchParams(startOn('zatoka')), players));
  });
});

describe('lobby civilization picks', () => {
  const players = [
    slot(0, { claimable: true, type: 'human' }),
    slot(1),
    slot(2, { tribeId: WEREWOLF_TRIBE }),
  ];

  it('carries a chosen civilization from the lobby to the launched session', () => {
    const state = setSlotTribe(initialLobbyState(players, SKIRMISH), 1, SARACEN);
    const session = lobbySession('zatoka', state, players, OPTIONS, SEED);
    expect(session.seats.map((seat) => seat.tribe)).toEqual([undefined, SARACEN, undefined]);
    const entry = new URLSearchParams(lobbyStartEntry('zatoka', state, players, OPTIONS, SEED));
    expect(entry.get('tribes')).toBe(`1:${SARACEN}`);
    expect(mapSession(entry, players)).toEqual(session);
  });
});

describe('lobby computer levels', () => {
  const players = [
    slot(0, { claimable: true, type: 'human' }),
    slot(1, { claimable: true }),
    slot(2, { claimable: true, tribeId: WEREWOLF_TRIBE }),
    slot(3),
    slot(4, { hasComputerControl: false }),
    slot(5, { claimable: true, hasComputerControl: false }),
  ];

  it('carries the picked levels from the lobby to the launched session', () => {
    const state = setSlotDifficulty(
      setSlotDifficulty(initialLobbyState(players, SKIRMISH), 1, 'easy'),
      3,
      'medium',
    );
    const session = lobbySession('zatoka', state, players, OPTIONS, SEED);
    expect(session.seats.map((seat) => seat.difficulty)).toEqual([
      undefined,
      'easy',
      undefined,
      'medium',
      undefined,
      'hard',
    ]);
    const entry = new URLSearchParams(lobbyStartEntry('zatoka', state, players, OPTIONS, SEED));
    expect(entry.get('difficulty')).toBe('1:easy,3:medium,5:hard');
    expect(mapSession(entry, players)).toEqual(session);
  });
});

describe('lobbyStartEntry', () => {
  it('carries the map, the roster choices and explicit game options', () => {
    const players = [slot(0, { claimable: true, type: 'human' }), slot(1, { claimable: true })];
    const state = initialLobbyState(players, SKIRMISH);
    const params = new URLSearchParams(
      lobbyStartEntry(
        'zatoka',
        state,
        players,
        {
          fog: 'recon-fow',
          professionProgression: false,
          settlerNeeds: false,
          weather: 'map',
          dayNight: 'map',
          alliedVision: false,
          peace: 45,
          storageCapacity: null,
          basicYield: null,
          oreYield: null,
          papers: false,
          custom: STANDARD_CUSTOM_RULES,
        },
        SEED,
      ),
    );
    expect(params.get('map')).toBe('zatoka');
    expect(params.get('player')).toBe('0');
    expect(params.get('computer')).toBe('1');
    // The map's own computer seats need no naming: a Forteca-style roster launches with `?computer=` of the
    // offered seats alone, and the session still plays them.
    const forteca = [...players, slot(2), slot(6, { hidden: true })];
    const entry = new URLSearchParams(
      lobbyStartEntry('forteca', initialLobbyState(forteca, SKIRMISH), forteca, OPTIONS, SEED),
    );
    expect(entry.get('computer')).toBe('1');
    expect(
      lobbySession('forteca', initialLobbyState(forteca, SKIRMISH), forteca, OPTIONS, SEED).seats.map(
        (seat) => seat.mode,
      ),
    ).toEqual(['human', 'computer', 'map-ai', 'map-ai']);
    expect(params.get('fog')).toBe('recon-fow');
    expect(params.get('progression')).toBe('off');
    expect(params.get('needs')).toBe('off');
    expect(params.get('alliedvision')).toBe('off');
    expect(params.get('weathermode')).toBe('map');
    expect(params.get('daynight')).toBe('map');
    expect(params.get('peace')).toBe('45');
    expect(params.get('papers')).toBe('off');
  });
});

describe('a start from the map list', () => {
  const players = [slot(0, { claimable: true, type: 'human' }), slot(1), slot(2, { claimable: true })];
  const story = mapItem({
    id: 'dolina',
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    mapTypes: [MAP_TYPE.SINGLE_PLAYER_FREE],
    players,
  });

  it('is offered on a map one person plays as it was made, not on one with seats or a mode to set', () => {
    expect(startsFromList(story)).toBe(true);
    expect(startsFromList({ ...story, types: SKIRMISH })).toBe(false);
    expect(startsFromList({ ...story, modes: [story] })).toBe(false);
  });

  it('plays the map as its untouched lobby would, and as the player left that lobby', () => {
    const memory = initialLobbyMemory();
    const start = () => new URLSearchParams(listStartEntry(story, memory, new URLSearchParams(), SEED));
    const options = localLobbyOptions(new URLSearchParams(), story.types);
    const untouched = lobbyStartEntry(
      story.id,
      initialLobbyState(players, story.types),
      players,
      { ...options, oreYield: mapOreYield(story.roomDefaults) },
      SEED,
    );
    expect(start().toString()).toBe(new URLSearchParams(untouched).toString());
    memory.rosters.set(story.id, claimSeat(initialLobbyState(players, story.types), 2));
    memory.options.set(story.id, { ...options, settlerNeeds: false });
    expect([start().get('player'), start().get('needs')]).toEqual(['2', 'off']);
  });

  it("takes the map's own ore richness until the lobby was left with the authored stock", () => {
    const rich = { ...story, roomDefaults: { oreYield: 3 } } as const;
    const memory = initialLobbyMemory();
    const ore = () =>
      new URLSearchParams(listStartEntry(rich, memory, new URLSearchParams(), SEED)).get('oreyield');
    expect(ore()).toBe('3');
    memory.options.set(rich.id, { ...localLobbyOptions(new URLSearchParams(), rich.types), oreYield: null });
    expect(ore()).toBeNull();
  });
});
