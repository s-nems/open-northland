import { mapStringLookup } from '@open-northland/content/map/strings';
import { currentLocale, mapTextLanguage, messages } from '@open-northland/i18n';
import { ownWinMission } from '@open-northland/world/game/map/duel-goal';
import { missionGoals } from '@open-northland/world/game/map/mission-brief';
import type { AssembledMapWorld } from '../map/boot.js';

const SENTENCE_END = /[.!?。！？]$/u;

/** How a duel on the world's map is won, in one or two sentences: the map's own goal where its script has
 *  one, and the opponent's defeat, which always wins. */
export function duelGoalText(
  { hosted: { host }, texts }: Pick<AssembledMapWorld, 'hosted' | 'texts'>,
  seat: number | 'observer' | undefined,
): string {
  const copy = messages().rankedGame.start;
  if (typeof seat !== 'number') return copy.defeat;
  const mission = ownWinMission(host.missions, seat);
  if (mission === null) return copy.defeat;
  const textOf = mapStringLookup(texts, mapTextLanguage(currentLocale()));
  const goal = missionGoals(host.missionStatus(), textOf, host.tick, seat).find(
    ({ key }) => key === String(mission),
  );
  if (goal === undefined) return copy.defeat;
  const own = SENTENCE_END.test(goal.text) ? goal.text : `${goal.text}.`;
  return `${own} ${copy.orDefeat}`;
}
