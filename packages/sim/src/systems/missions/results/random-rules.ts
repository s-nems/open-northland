import { type MissionPass, setMissionActive } from '../pass.js';

/**
 * Our line: switch on `count` of the missions `indexes` lists, each drawn once from the match's
 * generator in turn among those not drawn yet; a count of at least the list switches every one on
 * without a draw. Switching on a mission already on restarts nothing, as `ActivateMission` does.
 */
export function switchOnRandomMissions(pass: MissionPass, indexes: readonly number[], count: number): void {
  if (count >= indexes.length) {
    for (const index of indexes) setMissionActive(pass, index, true);
    return;
  }
  const left = [...indexes];
  for (let drawn = 0; drawn < count; drawn++) {
    const at = drawn + pass.ctx.rng.int(left.length - drawn);
    const index = left[at];
    if (index === undefined) return;
    left[at] = left[drawn] ?? index;
    left[drawn] = index;
    setMissionActive(pass, index, true);
  }
}
