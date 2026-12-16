import type { SimEvent } from '@open-northland/sim';

/** Whether a single-player clock stops on the tick of `event`, for the app to swap the world (a
 *  sub-mission transition) or to play a campaign or map film over it. */
export function stopsClockForHandover(event: SimEvent): boolean {
  return event.kind === 'missionSubMission' || event.kind === 'missionVideo' || event.kind === 'missionFilm';
}
