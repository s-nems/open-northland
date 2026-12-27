import { messages } from '@open-northland/i18n';
import type { RoomView } from '@open-northland/net-protocol';
import { type MenuConfirmCopy, menuConfirm } from '../confirm.js';
import type { RoomScreen } from './room/types.js';

interface LeaveQuestionDeps {
  /** What the question is asked over. */
  readonly anchor: HTMLElement;
  readonly room: () => RoomScreen | null;
  /** The room as the relay has it. */
  readonly view: () => RoomView | null;
  readonly leave: () => void;
}

/** The question of a room that costs nothing but the place in it. */
export function placeQuestion(): MenuConfirmCopy {
  const copy = messages().network;
  return { title: copy.leaveTitle, message: copy.leavePrompt, confirm: copy.confirmLeave, cancel: copy.stay };
}

/** Asks the player whether to leave the room, where that costs more than the place in it. The question goes with
 *  the room, and once the room is further than it was: its answer would be about what is no more. */
export function leaveQuestion({ anchor, room, view, leave }: LeaveQuestionDeps) {
  let asked: { readonly at: string | undefined; readonly gone: AbortController } | null = null;
  /** How far the room is, by which leaving it costs more or less. */
  const stage = (): string | undefined => {
    const now = view();
    return now?.ranked?.phase ?? now?.state;
  };
  function drop(): void {
    asked?.gone.abort();
    asked = null;
  }
  return {
    drop,
    /** The relay told of the room. */
    observe(): void {
      if (asked !== null && asked.at !== stage()) drop();
    },
    /** Leaves the room; `always` asks also where it costs the place alone. */
    async ask(always: boolean): Promise<void> {
      const left = room();
      if (left === null) return;
      const at = stage();
      const prompt = left.leavePrompt() ?? (always ? placeQuestion() : null);
      if (prompt !== null) {
        const gone = new AbortController();
        asked = { at, gone };
        if (!(await menuConfirm(anchor, prompt, gone.signal))) return;
      }
      if (room() === left && stage() === at) leave();
    },
  };
}
