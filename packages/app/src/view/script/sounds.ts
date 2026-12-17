import type { SimEvent } from '@open-northland/sim';

/** The sounds a map's rules play. They reach the frame's sounds from the script's own path, so one a
 *  rule's film holds back plays after the film, not under it. */
export interface ScriptSounds {
  /** Hears the script's events as they act: at once, or after the film that held them. */
  onEvents(events: readonly SimEvent[]): void;
  /** `events` of a frame with the sounds that acted since the last call in place of those just raised;
   *  the same list while there are none of either. */
  heard(events: readonly SimEvent[]): readonly SimEvent[];
}

const isScriptSound = (event: SimEvent): boolean => event.kind === 'missionSound';

export function createScriptSounds(): ScriptSounds {
  let due: SimEvent[] = [];
  return {
    onEvents(events) {
      for (const event of events) if (isScriptSound(event)) due.push(event);
    },
    heard(events) {
      if (due.length === 0 && !events.some(isScriptSound)) return events;
      const heard = [...events.filter((event) => !isScriptSound(event)), ...due];
      due = [];
      return heard;
    },
  };
}
