import {
  FULL_DARKNESS_PCT,
  MAP_WEATHER_DENSITY_FULL,
  MISSION_GUI_MARKERS,
  MISSION_WEATHER_DENSITY_SCALE,
  NAMED_SEAT_PLAYER,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data';
import { deliverMissionBriefing, isValidPlayer, nameHuman } from '../../../components/index.js';
import {
  type HighlightTarget,
  holdCamera,
  retainMissionPresentation,
} from '../../../components/missions/presentation.js';
import { contentIndex } from '../../../core/content-index.js';
import type { AreaMarkerStyle, ScriptSound, SimEvent } from '../../../core/events.js';
import { TICKS_PER_SECOND } from '../../../core/loop.js';
import { type HalfCellNode, hexagonRing, hexagonRingOnLattice } from '../../../nav/halfcell.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { missionHumans } from '../targets.js';

/** Open the briefing page for one seat or every seat (the original's line names none: every seat) and
 *  end the pass after this mission, whoever reads the page; with the replay flag the page is also what
 *  the seat's mission window opens on from now on. A seat outside the table is the map's data being
 *  wrong. */
export function playScriptedCutscene(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'PlayCutscene' }>,
): void {
  const seat = op.player === undefined ? null : scriptedSeat(op.player);
  if (seat === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  deliverMissionBriefing(pass.world, op.cutscene, op.replay, seat);
  pass.ctx.events.emit({ kind: 'missionCutscene', mission, page: op.cutscene, replay: op.replay, seat });
  pass.halted = true;
}

/** A game sound or a recording of the map, for one seat or every seat (the original's line names none:
 *  every seat), at a point or alike everywhere. A seat outside the table is the map's data being wrong. */
export function playScriptedSound(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'PlaySound' }>,
): void {
  const seat = op.player === undefined ? null : scriptedSeat(op.player);
  const sound = scriptSound(op);
  if (seat === undefined || sound === null) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const at = op.point === undefined ? null : { ...op.point };
  pass.ctx.events.emit({ kind: 'missionSound', sound, seat, at });
}

/** The sound a line names: a recording of the map where it names one, else the game's sound; neither is
 *  the map's data being wrong. */
function scriptSound(op: { readonly sound?: number; readonly recording?: number }): ScriptSound | null {
  if (op.recording !== undefined) return { kind: 'recording', recording: op.recording };
  return op.sound === undefined ? null : { kind: 'bank', soundType: op.sound };
}

/** Our line: change the music one seat or every seat hears, kept until another line changes it, or
 *  play it once, which keeps nothing. A seat outside the table is the map's data being wrong. */
export function playScriptedMusic(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'PlayMusic' }>,
): void {
  const seat = scriptedSeat(op.player);
  if (seat === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  if (op.once === true) pass.ctx.events.emit({ kind: 'missionMusicOnce', seat, music: op.music });
  else emitPersistent(pass, { kind: 'missionMusic', seat, music: op.music });
}

/** Our line: play a film of the map for one seat or every seat, and end the pass after this mission,
 *  as a briefing page does. A seat outside the table is the map's data being wrong. */
export function playScriptedFilm(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'PlayVideo' }>,
): void {
  const seat = scriptedSeat(op.player);
  if (seat === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  pass.ctx.events.emit({ kind: 'missionFilm', film: op.film, seat });
  pass.halted = true;
}

export function moveScriptedCamera(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'SetCameraPosition' }>,
): void {
  pass.ctx.events.emit({ kind: 'missionCamera', point: { ...op.point } });
}

/** Hold the player's view at the point, or every player's (20), until the first pass the line's game
 *  seconds after, or until an `UnfixCameraPosition` line with 0. */
export function fixScriptedCamera(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'FixCameraPosition' }>,
): void {
  const seat = scriptedSeat(op.player);
  if (seat === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const untilTick = op.seconds > 0 ? pass.ctx.tick + op.seconds * TICKS_PER_SECOND : null;
  const holds = holdCamera(pass.world, seat, { point: { ...op.point }, untilTick });
  pass.ctx.events.emit({ kind: 'missionCameraHolds', holds });
}

/** Give the player, or every player (20), the view back from a `FixCameraPosition` line. */
export function unfixScriptedCamera(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'UnfixCameraPosition' }>,
): void {
  const seat = scriptedSeat(op.player);
  if (seat === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  pass.ctx.events.emit({ kind: 'missionCameraHolds', holds: holdCamera(pass.world, seat, null) });
}

/** Follow the first human carrying the id, and select it too where the id is 0, the humans never given
 *  one; the flag is not read (original behavior, a reading). A missing human is the map's own data and
 *  reported as such. */
export function selectScriptedHuman(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SelectHuman' }>,
): void {
  const [first] = missionHumans(pass.world, op.humanId);
  if (first === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  pass.ctx.events.emit({
    kind: 'missionSelectHuman',
    entity: first,
    select: op.humanId === UNTAGGED_GROUP_NUMBER,
  });
}

/** Name the first human carrying the id after the map's own string. */
export function nameScriptedHuman(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetHumanName' }>,
): void {
  const [first] = missionHumans(pass.world, op.humanId);
  if (first === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  nameHuman(pass.world, first, op.stringId);
}

/** Move one of the ten GUI marker slots to the point, or clear it where the line says so (original
 *  behavior, a reading: the origin clears it). */
export function setScriptedGuiMarker(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetGuiMarker' }>,
): void {
  if (!Number.isInteger(op.objectId) || op.objectId < 0 || op.objectId >= MISSION_GUI_MARKERS) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  emitPersistent(pass, {
    kind: 'missionGuiMarker',
    marker: op.objectId,
    point: { ...op.point },
    placed: !op.clear,
  });
}

export function setScriptedImportMarker(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'SetImportLandscapeMarker' }>,
): void {
  emitPersistent(pass, { kind: 'missionImportMarker', point: { ...op.point }, placed: op.flag });
}

type AreaMarkerOpcode = 'SetMapAreaMarker' | 'SetMapAreaMarkerMagic' | 'SetMapAreaMarkerFire';
const AREA_MARKER_STYLES: Readonly<Record<AreaMarkerOpcode, AreaMarkerStyle>> = {
  SetMapAreaMarker: 'area',
  SetMapAreaMarkerMagic: 'magic',
  SetMapAreaMarkerFire: 'fire',
};

/** Place or take away area markers on the hexagon ring `range` points out from the point, one every
 *  `index` steps of the walk (reading). */
export function setScriptedAreaMarkers(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: AreaMarkerOpcode }>,
): void {
  const radius = Math.max(1, op.range);
  emitPersistent(pass, {
    kind: 'missionAreaMarkers',
    style: AREA_MARKER_STYLES[op.opcode],
    points: ringPoints(pass, op.point, radius, Math.max(1, op.index)),
    placed: op.flag,
  });
}

/** Every `spacing`th step of each side of the ring at `radius` around `centre`, the map's points
 *  alone; the whole ring on a mapless world. */
function ringPoints(
  pass: MissionPass,
  centre: HalfCellNode,
  radius: number,
  spacing: number,
): HalfCellNode[] {
  const terrain = pass.ctx.terrain;
  const ring =
    terrain === undefined
      ? hexagonRing(centre, radius)
      : hexagonRingOnLattice(centre, radius, terrain.width, terrain.height);
  const points: HalfCellNode[] = [];
  for (const { point, step } of ring) if (step % spacing === 0) points.push(point);
  return points;
}

/** Rain or snow over the square of half-side `range` around the point, at the script's density in
 *  hundredths; a zero clears it (reading). */
export function setScriptedWeather(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'SetWeather' }>,
): void {
  const density = Math.min(MAP_WEATHER_DENSITY_FULL, Math.max(0, op.amount * MISSION_WEATHER_DENSITY_SCALE));
  emitPersistent(pass, {
    kind: 'missionWeather',
    weather: op.flag ? 'snow' : 'rain',
    min: { hx: op.point.hx - op.range, hy: op.point.hy - op.range },
    max: { hx: op.point.hx + op.range, hy: op.point.hy + op.range },
    density,
  });
}

/** Our line: the whole world's light falls toward a night for every seat, kept until another line
 *  changes it; a level outside none to a full night is the map's data being wrong. */
export function setScriptedDarkness(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetDarkness' }>,
): void {
  const level = op.darknessPct;
  if (!Number.isInteger(level) || level < 0 || level > FULL_DARKNESS_PCT) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  emitPersistent(pass, { kind: 'missionDarkness', darknessPct: level });
}

/** Our line: a centre-screen notice shown once for one seat, or every seat for
 *  {@link NAMED_SEAT_PLAYER}; a seat outside the table is the map's data being wrong. */
export function showScriptedNotice(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'ShowNotice' }>,
): void {
  const seat = scriptedSeat(op.player);
  if (seat === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const notice = {
    title: op.titleStringId,
    ...(op.detailStringId === undefined ? {} : { detail: op.detailStringId }),
  };
  pass.ctx.events.emit({ kind: 'missionNotice', seat, notice });
}

/** The most humans one people highlight points at: a tutorial's few, never a whole settlement. */
export const MAX_HIGHLIGHTED_PEOPLE = 12;

/** Our line: highlight an interface control, the construction window's entry of a building type, or the
 *  humans of a group as it stands now, for one seat or every seat until a clear takes it away; the app
 *  draws it while the control or a human is on screen. A seat outside the table, a type the content
 *  lacks or a group with no human is the map's data being wrong. */
export function highlightScripted(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'HighlightControl' | 'HighlightBuilding' | 'HighlightHumans' }>,
): void {
  const seat = scriptedSeat(op.player);
  const target = highlightTarget(pass, op);
  if (seat === undefined || target === null) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  emitPersistent(pass, { kind: 'missionHighlight', seat, target, text: op.stringId ?? null });
}

function highlightTarget(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'HighlightControl' | 'HighlightBuilding' | 'HighlightHumans' }>,
): HighlightTarget | null {
  switch (op.opcode) {
    case 'HighlightControl':
      return { kind: 'control', control: op.control };
    case 'HighlightBuilding':
      return contentIndex(pass.ctx.content).buildings.has(op.houseType)
        ? { kind: 'building', houseType: op.houseType }
        : null;
    case 'HighlightHumans': {
      const entities = missionHumans(pass.world, op.humanId).slice(0, MAX_HIGHLIGHTED_PEOPLE);
      return entities.length === 0 ? null : { kind: 'people', humanId: op.humanId, entities };
    }
  }
}

/** Our line: take every highlight set for the seat away, or every highlight for every seat. */
export function clearScriptedHighlights(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'ClearHighlights' }>,
): void {
  const seat = scriptedSeat(op.player);
  if (seat === undefined) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  emitPersistent(pass, { kind: 'missionHighlightsCleared', seat });
}

/** A line's seat as an event names it: null for {@link NAMED_SEAT_PLAYER}, undefined outside the table. */
function scriptedSeat(player: number): number | null | undefined {
  if (player === NAMED_SEAT_PLAYER) return null;
  return isValidPlayer(player) ? player : undefined;
}

export function startScriptedEarthquake(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'StartEarthQuake' }>,
): void {
  pass.ctx.events.emit({ kind: 'missionEarthquake', seconds: Math.max(0, op.seconds) });
}

function emitPersistent(
  pass: MissionPass,
  event: Extract<
    SimEvent,
    {
      kind:
        | 'missionGuiMarker'
        | 'missionImportMarker'
        | 'missionAreaMarkers'
        | 'missionWeather'
        | 'missionHighlight'
        | 'missionHighlightsCleared'
        | 'missionMusic'
        | 'missionDarkness';
    }
  >,
): void {
  retainMissionPresentation(pass.world, event);
  pass.ctx.events.emit(event);
}
