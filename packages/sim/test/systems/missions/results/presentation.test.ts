import {
  FULL_DARKNESS_PCT,
  MISSION_INFO_LINES,
  NAMED_SEAT_PLAYER,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  cameraFixAt,
  infoLinesOf,
  missionBriefingPage,
  missionRecords,
  ownerOf,
  Person,
  ScriptedLook,
  ScriptedName,
  setDiplomacyStance,
} from '../../../../src/components/index.js';
import type { SimEvent } from '../../../../src/core/events.js';
import { type Simulation, TICKS_PER_SECOND } from '../../../../src/index.js';
import { hexDistance } from '../../../../src/nav/halfcell.js';
import type { MissionDefinition, MissionResultOp } from '../../../../src/systems/missions/index.js';
import { SUCCESSFUL_IF } from '../../../../src/systems/missions/index.js';
import { missionObjects } from '../../../../src/systems/missions/object-index.js';
import { MAX_HIGHLIGHTED_PEOPLE } from '../../../../src/systems/missions/results/presentation.js';
import {
  firingSim,
  HEADQUARTERS,
  LOAD_PASS,
  missionSim,
  PASS_TICKS,
  POINT,
  roundTrip,
  SOLDIER,
  spawn,
  stamped,
  WOODCUTTER,
} from '../support.js';

/**
 * The results that reach the player through the display: each fires its event, the two that outlive
 * the frame (the replayable briefing page, a human's name) write sim state, and the info lines keep
 * what to tally so the display can read it live.
 */

const OWNER = 0;
const OTHER_PLAYER = 1;
const HUMAN = 7;
const PAGE = 500;
const STRING = 21;
const MARKER = 3;
const LINE = 2;
const FAR = { hx: 40, hy: 40 };

function eventsAtLoadPass(results: readonly MissionResultOp[]): SimEvent[] {
  const sim = firingSim(results);
  sim.run(LOAD_PASS);
  return [...sim.events.current()];
}

function mission(definition: Partial<MissionDefinition>): MissionDefinition {
  return {
    successfullIf: SUCCESSFUL_IF.all,
    active: true,
    visible: false,
    goals: [],
    results: [],
    ...definition,
  };
}

describe('PlayCutscene', () => {
  it('opens the page, records it as the replayable briefing, and ends the pass', () => {
    const sim = missionSim([
      mission({ results: [{ opcode: 'PlayCutscene', cutscene: PAGE, replay: true }] }),
      mission({ results: [{ opcode: 'Exit' }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(sim.events.current()).toEqual([
      { kind: 'missionCutscene', mission: 0, page: PAGE, replay: true, seat: null },
    ]);
    expect(sim.missionBriefingPage()).toBe(PAGE);
    // The second mission waited for the next pass, which is when its own result fires.
    expect(missionRecords(sim.world)[1]?.active).toBe(true);
    sim.run(PASS_TICKS - LOAD_PASS);
    expect(sim.events.current()).toEqual([{ kind: 'missionExit', mission: 1 }]);
  });

  it('leaves the replayable page alone without the flag, and survives a save', () => {
    const sim = missionSim([
      mission({ results: [{ opcode: 'PlayCutscene', cutscene: PAGE, replay: true }] }),
      mission({ results: [{ opcode: 'PlayCutscene', cutscene: PAGE + 1, replay: false }] }),
    ]);
    // The first cutscene ends the load pass; the second page comes with the next pass.
    sim.run(PASS_TICKS);
    expect(missionBriefingPage(sim.world)).toBe(PAGE);
    expect(roundTrip(sim).missionBriefingPage()).toBe(PAGE);
    expect(sim.missionBriefingHistory()).toEqual([PAGE, PAGE + 1]);
    expect(roundTrip(sim).missionBriefingHistory()).toEqual([PAGE, PAGE + 1]);
    const detached = sim.missionBriefingHistory() as number[];
    detached.length = 0;
    expect(sim.missionBriefingHistory()).toEqual([PAGE, PAGE + 1]);
  });

  it('shows a page that names a seat to that seat alone, beside the pages of every seat', () => {
    const OWN = 1;
    const OTHER = 2;
    const sim = missionSim([
      mission({ results: [{ opcode: 'PlayCutscene', cutscene: PAGE, replay: true }] }),
      mission({ results: [{ opcode: 'PlayCutscene', cutscene: PAGE + 1, replay: true, player: OWN }] }),
    ]);
    sim.run(PASS_TICKS);
    expect(sim.events.current()).toEqual([
      { kind: 'missionCutscene', mission: 1, page: PAGE + 1, replay: true, seat: OWN },
    ]);
    const restored = roundTrip(sim);
    expect(restored.missionBriefingHistory(OWN)).toEqual([PAGE, PAGE + 1]);
    expect(restored.missionBriefingPage(OWN)).toBe(PAGE + 1);
    expect(restored.missionBriefingHistory(OTHER)).toEqual([PAGE]);
    expect(restored.missionBriefingPage(OTHER)).toBe(PAGE);
  });
});

describe('PlayVideo', () => {
  const FILM = 1;
  const OUTSIDE_SEAT = 21;

  it("plays a map film for a seat or every seat after its rule's other results, and ends the pass", () => {
    const sim = missionSim([
      mission({
        results: [
          { opcode: 'PlayVideo', player: OWNER, film: FILM },
          { opcode: 'PlayVideo', player: NAMED_SEAT_PLAYER, film: FILM },
          { opcode: 'PlayVideo', player: OUTSIDE_SEAT, film: FILM },
        ],
      }),
      mission({ results: [{ opcode: 'Exit' }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(sim.events.current()).toEqual([
      { kind: 'missionFilm', film: FILM, seat: OWNER },
      { kind: 'missionFilm', film: FILM, seat: null },
      { kind: 'missionResultFailed', mission: 0, opcode: 'PlayVideo' },
    ]);
    // The second mission waited for the next pass, as after a briefing page.
    sim.run(PASS_TICKS - LOAD_PASS);
    expect(sim.events.current()).toEqual([{ kind: 'missionExit', mission: 1 }]);
  });
});

describe('the one-shot display results', () => {
  it("fire their events with the line's point", () => {
    expect(
      eventsAtLoadPass([
        { opcode: 'PlaySound', sound: 56, point: POINT },
        { opcode: 'SetCameraPosition', point: FAR },
        { opcode: 'StartEarthQuake', seconds: 3 },
        { opcode: 'SetImportLandscapeMarker', point: POINT, flag: true },
      ]),
    ).toEqual([
      { kind: 'missionSound', sound: { kind: 'bank', soundType: 56 }, seat: null, at: POINT },
      { kind: 'missionCamera', point: FAR },
      { kind: 'missionEarthquake', seconds: 3 },
      { kind: 'missionImportMarker', point: POINT, placed: true },
    ]);
  });

  it('show a notice to one seat or every seat, with its second line where it has one', () => {
    expect(
      eventsAtLoadPass([
        { opcode: 'ShowNotice', player: OWNER, titleStringId: STRING, detailStringId: STRING + 1 },
        { opcode: 'ShowNotice', player: 20, titleStringId: STRING },
        { opcode: 'ShowNotice', player: 21, titleStringId: STRING },
      ]),
    ).toEqual([
      { kind: 'missionNotice', seat: OWNER, notice: { title: STRING, detail: STRING + 1 } },
      { kind: 'missionNotice', seat: null, notice: { title: STRING } },
      { kind: 'missionResultFailed', mission: 0, opcode: 'ShowNotice' },
    ]);
  });

  it('places a GUI marker on a point and clears it where the line says so; a slot past the ten is refused', () => {
    expect(
      eventsAtLoadPass([
        { opcode: 'SetGuiMarker', objectId: MARKER, point: POINT, clear: false },
        { opcode: 'SetGuiMarker', objectId: MARKER, point: { hx: 0, hy: 0 }, clear: true },
        { opcode: 'SetGuiMarker', objectId: 10, point: POINT, clear: false },
      ]),
    ).toEqual([
      { kind: 'missionGuiMarker', marker: MARKER, point: POINT, placed: true },
      { kind: 'missionGuiMarker', marker: MARKER, point: { hx: 0, hy: 0 }, placed: false },
      { kind: 'missionResultFailed', mission: 0, opcode: 'SetGuiMarker' },
    ]);
  });

  it('scales the weather density and names the kind after the flag', () => {
    expect(
      eventsAtLoadPass([
        { opcode: 'SetWeather', point: POINT, range: 5, flag: false, amount: 15 },
        { opcode: 'SetWeather', point: POINT, range: 5, flag: true, amount: 200 },
      ]),
    ).toEqual([
      {
        kind: 'missionWeather',
        weather: 'rain',
        min: { hx: POINT.hx - 5, hy: POINT.hy - 5 },
        max: { hx: POINT.hx + 5, hy: POINT.hy + 5 },
        density: 1500,
      },
      {
        kind: 'missionWeather',
        weather: 'snow',
        min: { hx: POINT.hx - 5, hy: POINT.hy - 5 },
        max: { hx: POINT.hx + 5, hy: POINT.hy + 5 },
        density: 10000,
      },
    ]);
  });

  it('places no area markers for a ring that misses the map, whatever its range or centre', () => {
    const far = { hx: 2_000_000_000, hy: 0 };
    const rings = eventsAtLoadPass([
      { opcode: 'SetMapAreaMarker', point: POINT, range: 2 ** 31 - 1, flag: true, index: 1 },
      { opcode: 'SetMapAreaMarker', point: far, range: 1_000_000_000, flag: true, index: 1 },
    ]);
    expect(rings).toMatchObject([
      { kind: 'missionAreaMarkers', points: [] },
      { kind: 'missionAreaMarkers', points: [] },
    ]);
  });

  it('walks the hexagon ring for the area markers, every nth step', () => {
    const odd = { hx: 21, hy: 21 };
    const [ring, sparse, oddRing] = eventsAtLoadPass([
      { opcode: 'SetMapAreaMarker', point: POINT, range: 2, flag: true, index: 1 },
      { opcode: 'SetMapAreaMarkerMagic', point: POINT, range: 2, flag: false, index: 4 },
      { opcode: 'SetMapAreaMarkerFire', point: odd, range: 3, flag: true, index: 1 },
    ]);
    expect(ring?.kind).toBe('missionAreaMarkers');
    if (
      ring?.kind !== 'missionAreaMarkers' ||
      sparse?.kind !== 'missionAreaMarkers' ||
      oddRing?.kind !== 'missionAreaMarkers'
    )
      return;
    expect(ring.style).toBe('area');
    expect(ring.placed).toBe(true);
    // Twelve distinct points, every one exactly the range away under the goals' own metric.
    expect(ring.points).toHaveLength(12);
    expect(new Set(ring.points.map((p) => `${p.hx},${p.hy}`)).size).toBe(12);
    expect(ring.points.every((p) => hexDistance(p, POINT) === 2)).toBe(true);
    expect(oddRing.style).toBe('fire');
    expect(oddRing.points).toHaveLength(18);
    expect(oddRing.points.every((p) => hexDistance(p, odd) === 3)).toBe(true);
    // The walk starts `range` steps north-west of the point and turns east first.
    expect(ring.points.slice(0, 3)).toEqual([
      { hx: 19, hy: 18 },
      { hx: 20, hy: 18 },
      { hx: 21, hy: 18 },
    ]);
    expect(sparse.style).toBe('magic');
    expect(sparse.placed).toBe(false);
    // The step count restarts on every side, so a spacing beyond the side keeps the six corners.
    expect(sparse.points).toHaveLength(6);
    expect(sparse.points[0]).toEqual({ hx: 19, hy: 18 });
  });
});

describe('the highlights', () => {
  /** A pass after the load pass, when the second rule clears one seat's; the third clears all after. */
  const CLEAR_SECONDS = 3;
  const CLEAR_ALL_SECONDS = 2 * CLEAR_SECONDS;
  /** A seat past the table, and a house type the content lacks. */
  const OUTSIDE_SEAT = 21;
  const UNKNOWN_HOUSE = 999;

  it('keep one highlight per seat and target until a clear, through a save', () => {
    const sim = missionSim([
      mission({
        results: [
          { opcode: 'HighlightControl', player: OWNER, control: 'buildMenu', stringId: STRING },
          { opcode: 'HighlightBuilding', player: NAMED_SEAT_PLAYER, houseType: HEADQUARTERS },
          { opcode: 'HighlightControl', player: OTHER_PLAYER, control: 'buildMenu' },
          // Set again: the new text, at the end.
          { opcode: 'HighlightControl', player: OWNER, control: 'buildMenu', stringId: STRING + 1 },
          { opcode: 'HighlightControl', player: OUTSIDE_SEAT, control: 'knowledge' },
          { opcode: 'HighlightBuilding', player: OWNER, houseType: UNKNOWN_HOUSE },
        ],
      }),
      mission({
        goals: [{ opcode: 'TimeGone', seconds: CLEAR_SECONDS }],
        results: [{ opcode: 'ClearHighlights', player: OWNER }],
      }),
      mission({
        goals: [{ opcode: 'TimeGone', seconds: CLEAR_ALL_SECONDS }],
        results: [{ opcode: 'ClearHighlights', player: NAMED_SEAT_PLAYER }],
      }),
    ]);
    sim.run(LOAD_PASS);
    expect(sim.events.current().slice(-2)).toEqual([
      { kind: 'missionResultFailed', mission: 0, opcode: 'HighlightControl' },
      { kind: 'missionResultFailed', mission: 0, opcode: 'HighlightBuilding' },
    ]);
    const building = { seat: null, target: { kind: 'building', houseType: HEADQUARTERS } };
    const others = { seat: OTHER_PLAYER, target: { kind: 'control', control: 'buildMenu' } };
    expect(roundTrip(sim).missionPresentation().highlights).toEqual([
      building,
      others,
      { seat: OWNER, target: { kind: 'control', control: 'buildMenu' }, text: STRING + 1 },
    ]);

    sim.run(CLEAR_SECONDS * TICKS_PER_SECOND + PASS_TICKS);
    // A seat's clear leaves another seat's highlights and those set for every seat.
    expect(sim.missionPresentation().highlights).toEqual([building, others]);

    sim.run((CLEAR_ALL_SECONDS - CLEAR_SECONDS) * TICKS_PER_SECOND + PASS_TICKS);
    // A clear for every seat takes every seat's away.
    expect(sim.missionPresentation().highlights).toEqual([]);
  });

  it('point at no more of a group than the cap, and not at one who joins it later', () => {
    const sim = firingSim([{ opcode: 'HighlightHumans', player: OWNER, humanId: HUMAN }]);
    for (let i = 0; i <= MAX_HIGHLIGHTED_PEOPLE; i++) spawn(sim, { player: OWNER, missionId: HUMAN });
    sim.run(LOAD_PASS);
    const pointed = missionObjects(sim.world, HUMAN).slice(0, MAX_HIGHLIGHTED_PEOPLE);
    spawn(sim, { player: OWNER, missionId: HUMAN });
    sim.run(PASS_TICKS);
    expect(missionObjects(sim.world, HUMAN)).toHaveLength(MAX_HIGHLIGHTED_PEOPLE + 2);
    expect(sim.missionPresentation().highlights).toEqual([
      { seat: OWNER, target: { kind: 'people', humanId: HUMAN, entities: pointed } },
    ]);
  });

  it("point at a group's humans as it stands when the line runs, and report a group with nobody in it", () => {
    const sim = firingSim([
      { opcode: 'HighlightHumans', player: OWNER, humanId: HUMAN, stringId: STRING },
      { opcode: 'HighlightHumans', player: OWNER, humanId: HUMAN + 1 },
    ]);
    spawn(sim, { player: OWNER, missionId: HUMAN });
    spawn(sim, { player: OWNER, missionId: HUMAN, at: FAR });
    spawn(sim, { player: OWNER });
    sim.run(LOAD_PASS);
    expect(sim.events.current()).toContainEqual({
      kind: 'missionResultFailed',
      mission: 0,
      opcode: 'HighlightHumans',
    });
    const group = missionObjects(sim.world, HUMAN);
    expect(roundTrip(sim).missionPresentation().highlights).toEqual([
      { seat: OWNER, target: { kind: 'people', humanId: HUMAN, entities: group }, text: STRING },
    ]);
  });
});

describe('the map recordings and music', () => {
  const RECORDING = 2;
  const SOUND = 56;
  const OUTSIDE_SEAT = 21;
  const LATER_SECONDS = 3;

  it('play a recording or a game sound at a point or everywhere for a seat, and refuse a seat past the table', () => {
    const sim = firingSim([
      { opcode: 'PlaySound', player: OWNER, recording: RECORDING, point: POINT },
      { opcode: 'PlaySound', player: NAMED_SEAT_PLAYER, recording: RECORDING },
      { opcode: 'PlaySound', player: OWNER, sound: SOUND },
      { opcode: 'PlaySound', player: OUTSIDE_SEAT, recording: RECORDING },
    ]);
    sim.run(LOAD_PASS);
    const recording = { kind: 'recording', recording: RECORDING } as const;
    expect(sim.events.current().filter((event) => event.kind.startsWith('mission'))).toEqual(
      expect.arrayContaining([
        { kind: 'missionSound', sound: recording, seat: OWNER, at: POINT },
        { kind: 'missionSound', sound: recording, seat: null, at: null },
        { kind: 'missionSound', sound: { kind: 'bank', soundType: SOUND }, seat: OWNER, at: null },
        { kind: 'missionResultFailed', mission: 0, opcode: 'PlaySound' },
      ]),
    );
  });

  it("keep one music per seat until a choice for every seat takes the seats' own away, through a save", () => {
    const own = { kind: 'recording', recording: RECORDING } as const;
    const piece = { kind: 'piece', music: 'cultureViking' } as const;
    const sim = missionSim([
      mission({
        results: [
          { opcode: 'PlayMusic', player: OWNER, music: own },
          { opcode: 'PlayMusic', player: OTHER_PLAYER, music: piece },
          // Set again: the seat's new choice replaces its old one.
          { opcode: 'PlayMusic', player: OWNER, music: piece },
        ],
      }),
      mission({
        goals: [{ opcode: 'TimeGone', seconds: LATER_SECONDS }],
        results: [{ opcode: 'PlayMusic', player: NAMED_SEAT_PLAYER, music: { kind: 'listed' } }],
      }),
    ]);
    sim.run(LOAD_PASS);
    expect(roundTrip(sim).missionPresentation().music).toEqual([
      { seat: OTHER_PLAYER, music: piece },
      { seat: OWNER, music: piece },
    ]);
    sim.run(LATER_SECONDS * TICKS_PER_SECOND + PASS_TICKS);
    expect(sim.missionPresentation().music).toEqual([{ seat: null, music: { kind: 'listed' } }]);
  });

  it('play music once as a moment, keeping the music the seat hears', () => {
    const piece = { kind: 'piece', music: 'cultureViking' } as const;
    const sim = firingSim([{ opcode: 'PlayMusic', player: OWNER, music: piece, once: true }]);
    sim.run(LOAD_PASS);
    expect(sim.events.current()).toContainEqual({ kind: 'missionMusicOnce', seat: OWNER, music: piece });
    expect(sim.missionPresentation().music).toEqual([]);
  });
});

describe('the darkness', () => {
  /** A dusk, part of the way to a full night. */
  const DUSK = 40;
  /** A pass after the load pass, when the second rule lifts the darkness. */
  const LIFT_SECONDS = 3;

  it('falls for every seat and stays through a save until a level of 0 lifts it; a level past a full night is refused', () => {
    const sim = missionSim([
      mission({
        results: [
          { opcode: 'SetDarkness', darknessPct: DUSK },
          { opcode: 'SetDarkness', darknessPct: FULL_DARKNESS_PCT + 1 },
        ],
      }),
      mission({
        goals: [{ opcode: 'TimeGone', seconds: LIFT_SECONDS }],
        results: [{ opcode: 'SetDarkness', darknessPct: 0 }],
      }),
    ]);
    sim.run(LOAD_PASS);
    expect(sim.events.current()).toEqual([
      { kind: 'missionDarkness', darknessPct: DUSK },
      { kind: 'missionResultFailed', mission: 0, opcode: 'SetDarkness' },
    ]);
    expect(roundTrip(sim).missionPresentation().darknessPct).toBe(DUSK);

    sim.run(LIFT_SECONDS * TICKS_PER_SECOND + PASS_TICKS);
    expect(sim.missionPresentation().darknessPct).toBe(0);
  });

  it('is part of the hashed state', () => {
    const dark = firingSim([{ opcode: 'SetDarkness', darknessPct: DUSK }]);
    const light = firingSim([{ opcode: 'SetDarkness', darknessPct: 0 }]);
    dark.run(LOAD_PASS);
    light.run(LOAD_PASS);
    expect(dark.hashState()).not.toBe(light.hashState());
  });
});

describe('the camera holds', () => {
  const HOLD_SECONDS = 5;
  const SEAT_OUTSIDE = 21;
  const THIRD_PLAYER = 2;
  const holdEvents = (sim: Simulation) =>
    sim.events.current().filter((event) => event.kind === 'missionCameraHolds');

  it('hold a seat and every seat, free a seat on its own, and survive a save', () => {
    const sim = firingSim([
      { opcode: 'FixCameraPosition', player: NAMED_SEAT_PLAYER, point: FAR, seconds: 0 },
      { opcode: 'FixCameraPosition', player: OWNER, point: POINT, seconds: HOLD_SECONDS },
      { opcode: 'UnfixCameraPosition', player: OTHER_PLAYER },
      { opcode: 'FixCameraPosition', player: SEAT_OUTSIDE, point: POINT, seconds: 1 },
    ]);
    sim.run(LOAD_PASS);
    expect(sim.events.current()).toContainEqual({
      kind: 'missionResultFailed',
      mission: 0,
      opcode: 'FixCameraPosition',
    });
    const holds = sim.missionPresentation().cameraHolds;
    // The pass ran on the tick the run ended at.
    const until = sim.tick + HOLD_SECONDS * TICKS_PER_SECOND;
    expect(holds).toEqual([
      { seat: null, fix: { point: FAR, untilTick: null } },
      { seat: OWNER, fix: { point: POINT, untilTick: until } },
      { seat: OTHER_PLAYER, fix: null },
    ]);
    // Each line's event carries every hold as it stood after the line.
    expect(holdEvents(sim).at(-1)).toEqual({ kind: 'missionCameraHolds', holds });
    expect(cameraFixAt(holds, OWNER)).toEqual(POINT);
    expect(cameraFixAt(holds, OTHER_PLAYER)).toBeNull();
    expect(cameraFixAt(holds, THIRD_PLAYER)).toEqual(FAR);
    expect(cameraFixAt(holds, null)).toEqual(FAR);
    expect(roundTrip(sim).missionPresentation().cameraHolds).toEqual(holds);
  });

  it("end a timed hold at the first pass after its seconds, leaving the seat to every seat's hold", () => {
    const sim = firingSim([
      { opcode: 'FixCameraPosition', player: NAMED_SEAT_PLAYER, point: FAR, seconds: 0 },
      { opcode: 'FixCameraPosition', player: OWNER, point: POINT, seconds: HOLD_SECONDS },
    ]);
    sim.run(LOAD_PASS);
    const until = sim.tick + HOLD_SECONDS * TICKS_PER_SECOND;
    let endedAt: number | undefined;
    while (endedAt === undefined && sim.tick < until + PASS_TICKS) {
      sim.run(1);
      if (holdEvents(sim).length > 0) endedAt = sim.tick;
    }
    expect(endedAt).toBeGreaterThanOrEqual(until);
    expect(endedAt).toBeLessThan(until + PASS_TICKS);
    const holds = sim.missionPresentation().cameraHolds;
    expect(holds).toEqual([{ seat: null, fix: { point: FAR, untilTick: null } }]);
    expect(holdEvents(sim)).toEqual([{ kind: 'missionCameraHolds', holds }]);
    expect(cameraFixAt(holds, OWNER)).toEqual(FAR);
  });

  it('free every seat at once, its own holds too', () => {
    const sim = firingSim([
      { opcode: 'FixCameraPosition', player: NAMED_SEAT_PLAYER, point: FAR, seconds: 0 },
      { opcode: 'FixCameraPosition', player: OWNER, point: POINT, seconds: 0 },
      { opcode: 'UnfixCameraPosition', player: NAMED_SEAT_PLAYER },
    ]);
    sim.run(LOAD_PASS);
    expect(sim.missionPresentation().cameraHolds).toEqual([]);
  });
});

describe('SelectHuman and SetHumanName', () => {
  function withHuman(results: readonly MissionResultOp[]): Simulation {
    const sim = firingSim(results);
    spawn(sim, { player: OWNER, missionId: HUMAN });
    spawn(sim, { player: OWNER, missionId: HUMAN, at: FAR });
    return sim;
  }

  it('follow the first human carrying a nonzero id without selecting it, whatever the flag, and report an id nobody carries', () => {
    const sim = withHuman([
      { opcode: 'SelectHuman', humanId: HUMAN, flag: false },
      { opcode: 'SelectHuman', humanId: HUMAN + 1, flag: true },
    ]);
    sim.run(LOAD_PASS);
    const humans = sim.events.current().filter((e) => e.kind === 'missionSelectHuman');
    expect(humans).toEqual([{ kind: 'missionSelectHuman', entity: expect.any(Number), select: false }]);
    expect(sim.events.current()).toContainEqual({
      kind: 'missionResultFailed',
      mission: 0,
      opcode: 'SelectHuman',
    });
  });

  it('id 0 selects and follows the lowest unnumbered human of any player, whatever the flag', () => {
    const sim = firingSim([{ opcode: 'SelectHuman', humanId: UNTAGGED_GROUP_NUMBER, flag: true }]);
    spawn(sim, { player: OWNER, missionId: HUMAN });
    spawn(sim, { player: OTHER_PLAYER, at: FAR });
    spawn(sim, { player: OWNER });
    sim.run(LOAD_PASS);
    const [first] = [...sim.world.query(Person)].filter((e) => ownerOf(sim.world, e) === OTHER_PLAYER);
    expect(sim.events.current()).toContainEqual({ kind: 'missionSelectHuman', entity: first, select: true });
  });

  it('name the first human carrying the id, once, and keep the name through a save', () => {
    const sim = withHuman([{ opcode: 'SetHumanName', humanId: HUMAN, stringId: STRING }]);
    sim.run(LOAD_PASS);
    const [only, ...rest] = [...sim.world.query(ScriptedName)];
    expect(rest).toHaveLength(0);
    if (only === undefined) throw new Error('nobody was named');
    expect(sim.world.get(only, ScriptedName)).toEqual({ stringId: STRING });
    expect([...roundTrip(sim).world.query(ScriptedName)]).toHaveLength(1);
  });

  it('a spawn carrying a name stamps it at birth', () => {
    const sim = missionSim([]);
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: WOODCUTTER,
      tribe: 1,
      x: POINT.hx,
      y: POINT.hy,
      owner: OWNER,
      missionId: HUMAN,
      nameStringId: STRING,
    });
    sim.step();
    expect(sim.world.get(stamped(sim, HUMAN), ScriptedName)).toEqual({ stringId: STRING });
  });

  it("a spawn carrying the map's palette recipes keeps them as its look through a save", () => {
    const sim = missionSim([]);
    const paletteRecipes = ['golden weapons', 'red hero shirt'];
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: WOODCUTTER,
      tribe: 1,
      x: POINT.hx,
      y: POINT.hy,
      owner: OWNER,
      missionId: HUMAN,
      paletteRecipes,
    });
    sim.step();
    const look = sim.world.get(stamped(sim, HUMAN), ScriptedLook);
    expect(look).toEqual({ recipes: paletteRecipes });
    expect(look.recipes).not.toBe(paletteRecipes);
    const restored = roundTrip(sim);
    expect(restored.world.get(stamped(restored, HUMAN), ScriptedLook)).toEqual({ recipes: paletteRecipes });
  });
});

describe('the info lines', () => {
  it('set a plain string on one line, clear it, and refuse a line past the cap', () => {
    const sim = firingSim([
      { opcode: 'InfoShowString', player: OWNER, index: LINE, stringId: STRING },
      { opcode: 'InfoShowString', player: OWNER, index: MISSION_INFO_LINES - 1, stringId: STRING + 2 },
      { opcode: 'InfoShowString', player: OWNER, index: 0, stringId: STRING + 1 },
      { opcode: 'InfoClear', player: OWNER, index: 0 },
      { opcode: 'InfoShowString', player: OWNER, index: MISSION_INFO_LINES, stringId: STRING },
    ]);
    sim.run(LOAD_PASS);
    expect(sim.infoLines(OWNER)).toEqual([
      { index: LINE, stringId: STRING, count: 0, extra: 0 },
      { index: MISSION_INFO_LINES - 1, stringId: STRING + 2, count: 0, extra: 0 },
    ]);
    expect(sim.infoLines(OWNER + 1)).toEqual([]);
    expect(sim.events.current()).toContainEqual({
      kind: 'missionResultFailed',
      mission: 0,
      opcode: 'InfoShowString',
    });
  });

  it('a broadcast writes every player, and the tally follows the humans or soldiers in range', () => {
    const area = { stringId: STRING, point: POINT, range: 3, extra: 4 };
    const SOLDIERS_LINE = LINE + 1;
    const sim = firingSim([
      { opcode: 'InfoCountHumenInArea', player: 20, index: LINE, ...area },
      { opcode: 'InfoCountSoldiersInArea', player: OWNER, index: SOLDIERS_LINE, ...area },
    ]);
    // Soldiers stand where they spawn; the woodcutter is still in range on the pass that counts him.
    spawn(sim, { player: OWNER, at: POINT, job: SOLDIER });
    spawn(sim, { player: OWNER, at: { hx: POINT.hx + 2, hy: POINT.hy }, job: SOLDIER });
    spawn(sim, { player: OWNER, at: POINT, job: WOODCUTTER });
    spawn(sim, { player: OWNER, at: FAR, job: SOLDIER });
    spawn(sim, { player: OWNER + 1, at: POINT, job: SOLDIER });
    sim.run(LOAD_PASS);
    expect(infoLinesOf(sim.world, 5)).toHaveLength(1);
    const owners = [
      { index: LINE, stringId: STRING, count: 3, extra: 4 },
      { index: SOLDIERS_LINE, stringId: STRING, count: 2, extra: 4 },
    ];
    expect(sim.infoLines(OWNER)).toEqual(owners);
    expect(sim.infoLines(OWNER + 1)).toEqual([{ index: LINE, stringId: STRING, count: 1, extra: 4 }]);
    expect(roundTrip(sim).infoLines(OWNER)).toEqual(owners);
  });

  it("counts the units of the seat a line names, or of its reader's enemies, kept by a save", () => {
    const area = { stringId: STRING, point: POINT, range: 3, extra: 0 };
    const ALLY = OTHER_PLAYER + 1;
    const ENEMIES_LINE = LINE + 1;
    const sim = firingSim([
      { opcode: 'InfoCountSoldiersInArea', player: OWNER, index: LINE, ...area, counted: OTHER_PLAYER },
      { opcode: 'InfoCountSoldiersInArea', player: OWNER, index: ENEMIES_LINE, ...area, counted: 'enemies' },
    ]);
    setDiplomacyStance(sim.world, OWNER, ALLY, 'friend');
    setDiplomacyStance(sim.world, ALLY, OWNER, 'friend');
    spawn(sim, { player: OWNER, at: POINT, job: SOLDIER });
    spawn(sim, { player: OTHER_PLAYER, at: POINT, job: SOLDIER });
    spawn(sim, { player: OTHER_PLAYER, at: { hx: POINT.hx + 2, hy: POINT.hy }, job: SOLDIER });
    spawn(sim, { player: OTHER_PLAYER, at: FAR, job: SOLDIER });
    spawn(sim, { player: ALLY, at: POINT, job: SOLDIER });
    spawn(sim, { player: ALLY + 1, at: POINT, job: SOLDIER });
    sim.run(LOAD_PASS);
    // The ally is no enemy; the seat past it holds the enemy stance every pair starts at.
    const lines = [
      { index: LINE, stringId: STRING, count: 2, extra: 0 },
      { index: ENEMIES_LINE, stringId: STRING, count: 3, extra: 0 },
    ];
    expect(sim.infoLines(OWNER)).toEqual(lines);
    expect(roundTrip(sim).infoLines(OWNER)).toEqual(lines);
  });

  it('a countdown line names the tick its time runs out on, counted from when it ran, kept by a save', () => {
    const seconds = 600;
    const sim = firingSim([
      { opcode: 'ShowInfoCountdown', player: OWNER, index: LINE, stringId: STRING, seconds },
    ]);
    sim.run(LOAD_PASS);
    const line = {
      index: LINE,
      stringId: STRING,
      count: 0,
      extra: 0,
      endsAtTick: LOAD_PASS + seconds * TICKS_PER_SECOND,
    };
    expect(sim.infoLines(OWNER)).toEqual([line]);
    expect(roundTrip(sim).infoLines(OWNER)).toEqual([line]);
  });

  it("shows a viewer of no seat the broadcast lines that count nothing of one player's", () => {
    const BROADCAST = 20;
    const seconds = 600;
    const sim = firingSim([
      { opcode: 'ShowInfoCountdown', player: BROADCAST, index: LINE, stringId: STRING, seconds },
      { opcode: 'InfoShowString', player: OWNER, index: LINE + 1, stringId: STRING },
      {
        opcode: 'InfoCountHumenInArea',
        player: BROADCAST,
        index: LINE + 2,
        stringId: STRING,
        point: POINT,
        range: 3,
        extra: 0,
      },
    ]);
    sim.run(LOAD_PASS);
    expect(sim.infoLines(null)).toEqual([
      {
        index: LINE,
        stringId: STRING,
        count: 0,
        extra: 0,
        endsAtTick: LOAD_PASS + seconds * TICKS_PER_SECOND,
      },
    ]);
  });
});

describe('the mission status probe', () => {
  it('lists every mission with its description id and live flags', () => {
    const sim = missionSim([
      mission({
        description: STRING,
        visible: true,
        results: [{ opcode: 'ActivateMission', missionIndex: 1 }],
      }),
      mission({
        active: false,
        visible: true,
        description: STRING + 1,
        goals: [{ opcode: 'TimeGone', seconds: 3600 }],
      }),
      mission({ visible: false }),
    ]);
    expect(sim.missionStatus().map((m) => [m.index, m.description, m.visible, m.active, m.done])).toEqual([
      [0, STRING, true, true, false],
      [1, STRING + 1, true, false, false],
      [2, undefined, false, true, false],
    ]);
    sim.run(LOAD_PASS);
    expect(sim.missionStatus().map((m) => [m.active, m.done])).toEqual([
      [false, true],
      [true, false],
      [false, true],
    ]);
  });

  it("counts a goal's countdown from its mission's switch on, whole while it was never on, across a save", () => {
    const seconds = 462;
    const sim = missionSim([
      mission({
        description: STRING,
        descriptionCountdown: seconds,
        goals: [{ opcode: 'TimeGone', seconds: 3600 }],
      }),
      mission({ active: false, description: STRING, descriptionCountdown: seconds }),
    ]);
    expect(sim.missionStatus()[0]?.countdown).toEqual({ seconds });
    sim.run(PASS_TICKS);
    const running = { seconds, endsAtTick: LOAD_PASS + seconds * TICKS_PER_SECOND };
    expect(sim.missionStatus().map((m) => m.countdown)).toEqual([running, { seconds }]);
    expect(roundTrip(sim).missionStatus()[0]?.countdown).toEqual(running);
  });

  it('keeps a fired goal marked done after a repeatable trigger becomes false', () => {
    const sim = missionSim([
      mission({
        description: STRING,
        visible: true,
        goals: [{ opcode: 'IfMissionIsActive', missionIndex: 1 }],
        results: [
          { opcode: 'DeactivateMission', missionIndex: 1 },
          { opcode: 'ActivateMission', missionIndex: 0 },
        ],
      }),
      mission({ goals: [{ opcode: 'TimeGone', seconds: 3600 }] }),
    ]);
    sim.run(LOAD_PASS);
    expect(sim.missionStatus()[0]).toMatchObject({ active: true, done: true, fireCount: 1 });
    sim.run(PASS_TICKS - LOAD_PASS);
    expect(missionRecords(sim.world)[0]?.evaluated).toBe(false);
    expect(sim.missionStatus()[0]).toMatchObject({ active: true, done: true, fireCount: 1 });
    expect(roundTrip(sim).missionStatus()[0]?.done).toBe(true);
  });
});
