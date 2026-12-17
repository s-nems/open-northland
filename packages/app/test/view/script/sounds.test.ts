import type { SimEvent } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { createScriptSounds } from '../../../src/view/script/sounds.js';

const sound: SimEvent = {
  kind: 'missionSound',
  sound: { kind: 'recording', recording: 0 },
  seat: null,
  at: null,
};
const other: SimEvent = { kind: 'missionLandscapeChanged' };

describe('the sounds of a map`s rules', () => {
  it('play once in the frame they act, and after the film that held them back', () => {
    const sounds = createScriptSounds();
    sounds.onEvents([other, sound]);
    expect(sounds.heard([other, sound])).toEqual([other, sound]);
    expect(sounds.heard([])).toEqual([]);
    // A film holds this batch: the frame raises it, the script's path passes it on later.
    expect(sounds.heard([sound, other])).toEqual([other]);
    sounds.onEvents([sound, other]);
    expect(sounds.heard([])).toEqual([sound]);
  });
});
