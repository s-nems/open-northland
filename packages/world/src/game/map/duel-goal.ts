import { type MissionScript, SUCCESSFUL_IF } from '@open-northland/sim';

/** The win a script gives a seat for more than an opponent brought down, by the mission whose goal text
 *  says so at the start; null where defeating the opponent is the whole of it, or no text says more. */
export function ownWinMission(script: MissionScript | undefined, seat: number): number | null {
  if (script === undefined) return null;
  const wins = script.missions.flatMap((mission, index) =>
    mission.results.some((result) => result.opcode === 'MissionWon' && result.player === seat) ? [index] : [],
  );
  if (!wins.some((index) => asksMoreThanDefeat(script, index, new Set()))) return null;
  const told = script.missions.flatMap((mission, index) =>
    mission.active &&
    mission.visible &&
    mission.description !== undefined &&
    (mission.descriptionPlayer ?? seat) === seat
      ? [{ index, own: mission.descriptionPlayer === seat }]
      : [],
  );
  return (told.find(({ own }) => own) ?? told[0])?.index ?? null;
}

/** Whether holding mission `index` takes anything besides a player's end, through the missions it names. */
function asksMoreThanDefeat(script: MissionScript, index: number, seen: Set<number>): boolean {
  const mission = script.missions[index];
  if (mission === undefined || seen.has(index)) return false;
  seen.add(index);
  return mission.goals.some((goal) => {
    switch (goal.opcode) {
      case 'True':
      case 'PlayerDied':
        return false;
      // Nobody of a player left, as some maps write a defeat.
      case 'Population':
        return (mission.successfullIf === SUCCESSFUL_IF.none) === (goal.negated === true);
      case 'IsMissionDone':
      case 'CheckMission':
      case 'IfMissionIsActive':
        return asksMoreThanDefeat(script, goal.missionIndex, seen);
      default:
        return true;
    }
  });
}

/** The missions that show a briefing page as the world starts, whatever anybody does. */
export function openingBriefings(script: MissionScript | undefined): ReadonlySet<number> {
  const opening = new Set<number>();
  script?.missions.forEach((mission, index) => {
    if (
      mission.active &&
      mission.goals.length > 0 &&
      mission.goals.every((goal) => goal.opcode === 'True') &&
      mission.results.some((result) => result.opcode === 'PlayCutscene')
    )
      opening.add(index);
  });
  return opening;
}
