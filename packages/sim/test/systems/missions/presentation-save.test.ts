import { describe, expect, it } from 'vitest';
import { retainMissionPresentation, seedMapWeather } from '../../../src/components/missions/presentation.js';
import { firingSim, LOAD_PASS, roundTrip } from './support.js';

const POINT = { hx: 12, hy: 14 };

describe('persistent mission presentation', () => {
  it('saves executor-created overlays without replaying one-shot events on restore', () => {
    const sim = firingSim([
      { opcode: 'SetGuiMarker', objectId: 3, point: POINT, clear: false },
      { opcode: 'SetImportLandscapeMarker', point: POINT, flag: true },
      { opcode: 'SetMapAreaMarkerMagic', point: POINT, range: 2, index: 1, flag: true },
      { opcode: 'SetWeather', point: POINT, range: 5, amount: 25, flag: false },
    ]);
    sim.run(LOAD_PASS);
    const before = sim.missionPresentation();
    expect(before.guiMarkers).toEqual([{ marker: 3, point: POINT }]);
    expect(before.groundMarkers).toHaveLength(13);
    expect(before.weather).toEqual([
      { weather: 'rain', min: { hx: 7, hy: 9 }, max: { hx: 17, hy: 19 }, density: 2500 },
    ]);
    const restored = roundTrip(sim);
    expect(restored.missionPresentation()).toEqual(before);
    expect(restored.events.current()).toEqual([]);
    sim.step();
    restored.step();
    expect(restored.hashState()).toBe(sim.hashState());
  });

  it('restores marker replacement and removal without resurrecting older styles or slots', () => {
    const sim = firingSim([]);
    retainMissionPresentation(sim.world, { kind: 'missionGuiMarker', marker: 0, point: POINT, placed: true });
    retainMissionPresentation(sim.world, {
      kind: 'missionGuiMarker',
      marker: 0,
      point: { hx: 0, hy: 0 },
      placed: false,
    });
    retainMissionPresentation(sim.world, {
      kind: 'missionAreaMarkers',
      style: 'area',
      points: [POINT],
      placed: true,
    });
    retainMissionPresentation(sim.world, { kind: 'missionImportMarker', point: POINT, placed: true });
    expect(sim.missionPresentation().groundMarkers).toEqual([{ style: 'import', point: POINT }]);
    retainMissionPresentation(sim.world, {
      kind: 'missionAreaMarkers',
      style: 'magic',
      points: [POINT],
      placed: false,
    });
    expect(roundTrip(sim).missionPresentation()).toEqual({
      guiMarkers: [],
      groundMarkers: [],
      weather: [],
      highlights: [],
      music: [],
      darknessPct: 0,
      cameraHolds: [],
    });
  });

  it('seeds map weather in file order, clamped, before a script write that then wins', () => {
    const square = { min: { hx: 7, hy: 9 }, max: { hx: 17, hy: 19 } };
    const sim = firingSim([{ opcode: 'SetWeather', point: POINT, range: 5, amount: 25, flag: false }]);
    seedMapWeather(sim.world, [
      { weather: 'rain', ...square, density: 300 },
      { weather: 'sand', min: { hx: 0, hy: 0 }, max: { hx: 40, hy: 40 }, density: 20000 },
      { weather: 'snow', ...square, density: -5 },
    ]);
    expect(sim.missionPresentation().weather).toEqual([
      { weather: 'rain', ...square, density: 300 },
      { weather: 'sand', min: { hx: 0, hy: 0 }, max: { hx: 40, hy: 40 }, density: 10000 },
      { weather: 'snow', ...square, density: 0 },
    ]);
    sim.run(LOAD_PASS);
    expect(sim.missionPresentation().weather).toEqual([
      { weather: 'sand', min: { hx: 0, hy: 0 }, max: { hx: 40, hy: 40 }, density: 10000 },
      { weather: 'snow', ...square, density: 0 },
      { weather: 'rain', ...square, density: 2500 },
    ]);
  });

  it('round-trips a seeded sand region through a save', () => {
    const sim = firingSim([]);
    seedMapWeather(sim.world, [{ weather: 'sand', min: POINT, max: { hx: 30, hy: 30 }, density: 700 }]);
    const restored = roundTrip(sim);
    expect(restored.missionPresentation().weather).toEqual([
      { weather: 'sand', min: POINT, max: { hx: 30, hy: 30 }, density: 700 },
    ]);
    expect(restored.hashState()).toBe(sim.hashState());
  });
});
