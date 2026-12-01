import { MapScript } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { assertMultiplayerMap } from '../../../src/game/map/multiplayer.js';

function script(opcode: string, multiplayer = true) {
  return MapScript.parse({
    ...(multiplayer ? { multiplayer: {} } : {}),
    missions: [{ results: [{ key: 'result', values: [opcode, '0', '0'] }] }],
  });
}

describe('multiplayer mission policy', () => {
  it('requires an authored multiplayer table even if a story map has several seats', () => {
    expect(() => assertMultiplayerMap(script('None', false))).toThrow('single-player');
    expect(() => assertMultiplayerMap(script('None'))).not.toThrow();
  });
  it.each(['StartSubMission', ' endsubmission '])('rejects network world transitions: %s', (opcode) => {
    expect(() => assertMultiplayerMap(script(opcode))).toThrow('transitions');
  });
});
