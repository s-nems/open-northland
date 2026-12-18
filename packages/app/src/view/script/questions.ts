import type { UiCue } from '@open-northland/audio';
import type { OpenQuestion, PlayerCommand, SimEvent } from '@open-northland/sim';
import type { SessionHost } from '@open-northland/world/session/host';
import { createPendingQuestions } from '../../hud/dom/map-question/pending.js';
import {
  createMapQuestionWindow,
  type MapQuestionView,
  type QuestionOpener,
} from '../../hud/dom/map-question/window.js';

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
  /** Hold the game paused while the window is open before a viewer who may answer; a shared clock
   *  ignores it. */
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
  /** The asking tick of each question of the last read, so an asking that arrives opens its window by
   *  itself, once. */
  let known = new Map<number, number>();
  /** The askings the player answered, as question to asking tick: hidden however many reads still list
   *  them, forgotten at the first read that does not. */
  const answered = new Map<number, number>();
  /** The question whose window is open, and who put it there; null while the player looks at none. */
  let viewed: number | null = null;
  let opener: QuestionOpener = 'rule';
  /** The row of the viewed question in the last read, found again only when either changed. */
  let viewedRow: OpenQuestion | null = null;
  /** The window's words and the row they were made from, made again only for another asking or a
   *  picture read since. */
  let view: MapQuestionView | null = null;
  let viewOf: OpenQuestion | null = null;
  /** The questions left waiting, counted again when a read or an answer changed them. */
  let waiting = 0;
  let held = false;
  let askedSeat: number | null | undefined;
  let asks = 0;

  const isAnswered = (row: OpenQuestion): boolean => answered.get(row.question) === row.askedTick;
  const firstWaiting = (): number | null => open.find((row) => !isAnswered(row))?.question ?? null;
  const recount = (): void => {
    waiting = 0;
    for (const row of open) if (!isAnswered(row)) waiting++;
  };
  const select = (): void => {
    viewedRow =
      viewed === null ? null : (open.find((row) => row.question === viewed && !isAnswered(row)) ?? null);
    if (viewedRow === null) viewed = null;
  };
  const look = (question: number | null, by: QuestionOpener): void => {
    viewed = question;
    opener = by;
    select();
  };

  const window = createMapQuestionWindow({
    plane: deps.plane,
    onPick: (question, answer) => {
      const seat = deps.seat();
      if (seat === null || !deps.canCommand() || viewedRow?.question !== question) return;
      deps.submit({ kind: 'answerQuestion', player: seat, question, answer });
      answered.set(question, viewedRow.askedTick);
      recount();
      // The player is deciding already: the next question waiting comes up in the same window.
      look(firstWaiting(), 'player');
    },
    onDismiss: () => look(null, 'player'),
    cue: deps.cue,
  });
  const pending = createPendingQuestions(deps.plane, () => {
    deps.cue('confirm');
    look(firstWaiting(), 'player');
  });

  const reread = (): void => {
    const seat = deps.seat();
    // Answers given for another seat say nothing of this one's askings.
    if (seat !== askedSeat) answered.clear();
    askedSeat = seat;
    const ask = ++asks;
    const take = (rows: readonly OpenQuestion[]): void => {
      if (disposed || ask !== asks) return;
      for (const [question, askedTick] of answered)
        if (!rows.some((row) => row.question === question && row.askedTick === askedTick))
          answered.delete(question);
      const arrived = rows.find((row) => known.get(row.question) !== row.askedTick);
      open = rows;
      known = new Map(rows.map((row) => [row.question, row.askedTick]));
      recount();
      select();
      // A new asking opens before a player who may answer it; one already looked at keeps its window.
      if (arrived !== undefined && viewed === null && deps.canCommand()) look(arrived.question, 'rule');
    };
    if (seat === null) take(NO_QUESTIONS);
    else void deps.host.openQuestions(seat).then(take);
  };
  reread();

  const refreshView = (): void => {
    const row = viewedRow;
    if (row === null) {
      view = null;
      viewOf = null;
      return;
    }
    if (view !== null && viewOf?.question === row.question && viewOf.askedTick === row.askedTick) {
      // The same asking: only a picture still being read can change its words.
      if (view.pictureUrl !== null || row.picture === null) return;
      const url = deps.pictureUrl(row.picture);
      if (url !== null) view = { ...view, pictureUrl: url };
      return;
    }
    viewOf = row;
    view = mapQuestionView(row, deps.mapText, deps.pictureUrl);
    if (view === null) look(null, opener);
  };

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
      refreshView();
      const enabled = deps.canCommand();
      window.show(view, enabled, opener);
      pending.update(view === null ? waiting : 0);
      // Only a viewer who may answer holds the game: a replay or a watcher runs on.
      const hold = view !== null && enabled;
      if (held !== hold) {
        held = hold;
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
