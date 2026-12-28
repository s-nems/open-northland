import type { Campaign } from '@open-northland/data';
import type { MissionScript } from '@open-northland/sim';
import { opensByWinning } from './progress.js';

/** Whether a win of seat `player` leads the script to end the map: a mission that wins, or one it switches on
 *  in turn, exits with a film or without. An exit only a defeat or a rival's win switches on is none, as
 *  community maps often have. */
function winExits(script: MissionScript | undefined, player: number): boolean {
  const missions = script?.missions ?? [];
  const led = new Set(
    missions.flatMap(({ results }, index) =>
      results.some((result) => result.opcode === 'MissionWon' && result.player === player) ? [index] : [],
    ),
  );
  // A set visits what is added while it is walked, each mission once.
  for (const index of led)
    for (const result of missions[index]?.results ?? []) {
      if (result.opcode === 'Exit' || result.opcode === 'Mission quit and play video') return true;
      if (result.opcode === 'ActivateMission') led.add(result.missionIndex);
    }
  return false;
}

/** Whether a win of `campaign`'s mission by seat `player` waits for its script to end the map. An original's
 *  always does; in a campaign that opens by winning, a map whose win never ends it shows its result at once. */
export function winWaitsForScript(
  campaign: Campaign,
  script: MissionScript | undefined,
  player: number,
): boolean {
  return !opensByWinning(campaign) || winExits(script, player);
}
