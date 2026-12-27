import type { UiCue } from '@open-northland/audio';
import type { PlayerCommand, SimEvent } from '@open-northland/sim';
import type { KeyBindings } from '@open-northland/ui/keybindings';
import type { SessionHost } from '@open-northland/world/session/index';
import { mountScriptButtons } from '../script/buttons.js';
import { mountScriptNotices } from '../script/notices.js';
import { mountScriptQuestions } from '../script/questions.js';
import type { LocalSeat } from './seat/local-seat.js';

/** What a map's script puts on the viewer's screen: its notices, its buttons and its questions. */
export interface ScriptHud {
  onEvents(events: readonly SimEvent[]): void;
  /** Once a frame, with the frame's tick. */
  frame(tick: number): void;
  /** The player bound the keys anew. */
  showKeys(): void;
  /** Its parts' ends in mount order, handed over one by one so that none depends on another's. */
  readonly disposers: readonly (() => void)[];
}

export function mountScriptHud(deps: {
  readonly plane: HTMLElement;
  readonly host: Pick<SessionHost, 'shownButtons' | 'openQuestions'>;
  readonly seat: LocalSeat;
  readonly lifetime: AbortSignal;
  readonly modalOpen: () => boolean;
  readonly mapText: (stringId: number) => string | undefined;
  readonly goodLabel: (goodType: number) => string | undefined;
  readonly pictureUrl: (asset: string) => string | null;
  readonly submit: (command: PlayerCommand) => void;
  readonly bindings: KeyBindings;
  /** Hold the game paused while a question's window is open. */
  readonly hold: (held: boolean) => void;
  readonly cue: (cue: UiCue) => void;
}): ScriptHud {
  const { plane, host, seat, lifetime, mapText, submit, cue } = deps;
  const { viewer } = seat;
  const canCommand = (): boolean => !seat.readOnly() && !lifetime.aborted;
  const asked = (): number | null => (viewer.wholeMap() ? null : viewer.seat());
  const notices = mountScriptNotices({
    plane,
    mapText,
    now: () => performance.now(),
    seat: asked,
  });
  const buttons = mountScriptButtons({
    plane,
    host,
    seat: asked,
    canCommand,
    modalOpen: deps.modalOpen,
    mapText,
    goodLabel: deps.goodLabel,
    submit,
    bindings: deps.bindings,
    cue,
  });
  const questions = mountScriptQuestions({
    plane,
    host,
    seat: asked,
    canCommand,
    mapText,
    pictureUrl: deps.pictureUrl,
    submit,
    hold: deps.hold,
    cue,
  });
  return {
    onEvents(events) {
      notices.onEvents(events);
      buttons.onEvents(events);
      questions.onEvents(events);
    },
    frame(tick) {
      notices.frame();
      buttons.frame(tick);
      questions.frame();
    },
    showKeys: () => buttons.showKeys(),
    disposers: [notices.dispose, buttons.dispose, questions.dispose],
  };
}
