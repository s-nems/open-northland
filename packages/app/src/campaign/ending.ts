import type { Campaign } from '@open-northland/data';
import type { MissionScript } from '@open-northland/sim';
import { opensByWinning } from './progress.js';

/** Whether the map's script ends the game itself other than on a defeat. */
function scriptExits(script: MissionScript | undefined): boolean {
  return (script?.missions ?? []).some(
    ({ results }) =>
      results.some(({ opcode }) => opcode === 'Exit') &&
      !results.some(({ opcode }) => opcode === 'MissionFailed'),
  );
}

/** Whether a win of `campaign`'s mission waits for its script to end the map. An original's always does;
 *  in a campaign that opens by winning, a map whose script never ends it shows its result at once. */
export function winWaitsForScript(campaign: Campaign, script: MissionScript | undefined): boolean {
  return !opensByWinning(campaign) || scriptExits(script);
}
