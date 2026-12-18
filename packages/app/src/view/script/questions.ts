import type { UiCue } from '@open-northland/audio';
import type { OpenQuestion, PlayerCommand, SimEvent } from '@open-northland/sim';
import type { SessionHost } from '@open-northland/world/session/host';
import { createPendingQuestions } from '../../hud/dom/map-question/pending.js';
import { createMapQuestionWindow, type MapQuestionView } from '../../hud/dom/map-question/window.js';

export interface ScriptQuestionsDeps {
  readonly plane: HTMLElement;
  readonly host: Pick<SessionHost, 'openQuestions'>;
  /** The seat whose questions show; null for a viewer who plays none. */
  readonly seat: () => number | null;
  /** False while the viewer may give no orders, as in a replay. */
  readonly canCommand: () => boolean;
  /** The map's own strings by id, in the player's map text language. */
  readonly mapText: (stringId: number) => string | undefined;
  /** Where a picture asset of the map shows from; null while it cannot be shown. */
  readonly pictureUrl: (asset: string) => string | null;
  readonly submit: (command: PlayerCommand) => void;
  /** Hold the game paused while the window is open; a shared clock ignores it. */
  readonly hold: (held: boolean) => void;
  readonly cue: (cue: UiCue) => void;
}

/** The questions a map's rules ask the viewer's seat: the window each opens in, the mark of those left
 *  waiting and the answer command. */
export interface ScriptQuestions {
  onEvents(events: readonly SimEvent[]): void;
  /** Once a frame. */
  frame(): void;
  dispose(): void;
}

const NO_QUESTIONS: readonly OpenQuestion[] = [];

/** `question` in words; null where the map has no words for its heading. An answer the map has no
 *  words for keeps its place with an empty caption, so a pick still names the right one. */
export function mapQuestionView(
  question: OpenQuestion,
  mapText: (stringId: number) => string | undefined,
  pictureUrl: (asset: string) => string | null,
): MapQuestionView | null {
  const title = mapText(question.titleStringId);
  if (title === undefined) return null;
  return {
    question: question.question,
    title,
    text: question.textStringId === null ? null : (mapText(question.textStringId) ?? null),
    pictureUrl: question.picture === null ? null : pictureUrl(question.picture),
    answers: question.answers.map((answer) => ({
      caption: mapText(answer.stringId) ?? '',
      icon: answer.icon,
    })),
  };
}

export function mountScriptQuestions(deps: ScriptQuestionsDeps): ScriptQuestions {
  let disposed = false;
  let open = NO_QUESTIONS;
  /** The questions of the last read, so one that arrives opens its window by itself, once. */
  let known = new Set<number>();
  /** The question whose window is open; null while the player looks at none. */
  let viewed: number | null = null;
  /** The questions the player answered that no later read confirmed gone yet: they wait no longer. The
   *  value is the read that was newest at the answer, so only a later one speaks of the answer. */
  const answered = new Map<number, number>();
  let held = false;
  let askedSeat: number | null | undefined;
  let asks = 0;

  const window = createMapQuestionWindow({
    plane: deps.plane,
    onPick: (question, answer) => {
      const seat = deps.seat();
      if (seat === null || !deps.canCommand()) return;
      deps.submit({ kind: 'answerQuestion', player: seat, question, answer });
      answered.set(question, asks);
      viewed = null;
    },
    onDismiss: () => {
      viewed = null;
    },
    cue: deps.cue,
  });
  const waiting = (): readonly OpenQuestion[] => open.filter((question) => !answered.has(question.question));
  const pending = createPendingQuestions(deps.plane, () => {
    deps.cue('confirm');
    viewed = waiting()[0]?.question ?? null;
  });

  const reread = (): void => {
    const seat = deps.seat();
    askedSeat = seat;
    const ask = ++asks;
    const take = (rows: readonly OpenQuestion[]): void => {
      if (disposed || ask !== asks) return;
      // A read made after an answer knows of it: the question left, or a rule asked it again.
      for (const [question, read] of answered) {
        if (ask <= read) continue;
        answered.delete(question);
        known.delete(question);
      }
      const arrived = rows.find((question) => !known.has(question.question));
      open = rows;
      known = new Set(rows.map((question) => question.question));
      // A new question opens before the player; one already looked at keeps its window.
      if (arrived !== undefined && viewed === null) viewed = arrived.question;
    };
    if (seat === null) take(NO_QUESTIONS);
    else void deps.host.openQuestions(seat).then(take);
  };
  reread();

  return {
    onEvents(events) {
      const seat = deps.seat();
      if (
        events.some(
          (event) => event.kind === 'missionQuestions' && (event.seat === null || event.seat === seat),
        )
      )
        reread();
    },
    frame() {
      if (deps.seat() !== askedSeat) reread();
      const question = viewed === null ? undefined : open.find((each) => each.question === viewed);
      const view = question === undefined ? null : mapQuestionView(question, deps.mapText, deps.pictureUrl);
      if (view === null) viewed = null;
      window.show(view, deps.canCommand());
      pending.update(view === null ? waiting().length : 0);
      if (held !== (view !== null)) {
        held = view !== null;
        deps.hold(held);
      }
    },
    dispose() {
      disposed = true;
      if (held) deps.hold(false);
      window.dispose();
      pending.dispose();
    },
  };
}
