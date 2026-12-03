import { describe, expect, it } from 'vitest';
import {
  FIRST_LOGIC_SOUND,
  LOGIC_SOUND_NAMES,
  logicSoundCode,
  logicSoundName,
} from '../../src/missions/sounds.js';

/** `ATOMIC_ANIMATION_EVENT_SOUND_FX_TYPE_MAXIMUM`, the first code the game names no sound by. */
const SOUND_LIMIT = 120;

describe('the logic sound names', () => {
  it('name each code from the first up to the last the game defines, once', () => {
    expect(new Set(LOGIC_SOUND_NAMES).size).toBe(LOGIC_SOUND_NAMES.length);
    expect(LOGIC_SOUND_NAMES.map(logicSoundCode)).toEqual(
      Array.from({ length: SOUND_LIMIT - FIRST_LOGIC_SOUND }, (_, at) => at + FIRST_LOGIC_SOUND),
    );
    for (const name of LOGIC_SOUND_NAMES) expect(logicSoundName(logicSoundCode(name))).toBe(name);
    expect([logicSoundCode('houseCrash'), logicSoundCode('openWoodenChest'), logicSoundCode('horn')]).toEqual(
      [42, 56, 60],
    );
  });

  it('name no sound by none or a code past the last', () => {
    expect([0, SOUND_LIMIT, 195, 5663, -1].map(logicSoundName)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});
