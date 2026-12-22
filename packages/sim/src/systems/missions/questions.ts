import type { ButtonIcon } from '@open-northland/data';
import { missionsEnabled, openSeatQuestions } from '../../components/index.js';
import type { QuestionCommand } from '../../core/commands/question.js';
import type { World } from '../../ecs/world.js';
import type { SystemContext } from '../context.js';
import type { MissionScript } from './script.js';
import { takeAnswer } from './system.js';

/** One question a seat has open, as the HUD shows it. */
export interface OpenQuestion {
  /** The question's index in the script's questions, which the `answerQuestion` command names. */
  readonly question: number;
  /** The tick a rule asked it: a question asked again after an answer carries a later one. */
  readonly askedTick: number;
  readonly titleStringId: number;
  readonly textStringId: number | null;
  /** The picture beside its words, an asset of the map by its id; null for none. */
  readonly picture: string | null;
  /** Its answers in order; the command names one by its place here. */
  readonly answers: readonly { readonly stringId: number; readonly icon: ButtonIcon | null }[];
}

/** The `answerQuestion` command: an answer to a question the seat has open closes it ({@link takeAnswer}). */
export function answerQuestion(world: World, ctx: SystemContext, command: QuestionCommand): void {
  const script = ctx.missions;
  const definition = script?.questions?.[command.question];
  if (script === undefined || definition === undefined || !missionsEnabled(world)) return;
  if (definition.answers[command.answer] === undefined) return;
  takeAnswer(world, ctx, script, {
    kind: 'answer',
    question: command.question,
    answer: command.answer,
    player: command.player,
  });
}

/** The questions `player` has open, in the order they were asked, as detached rows. */
export function openQuestions(
  world: World,
  script: MissionScript | undefined,
  player: number,
): OpenQuestion[] {
  const open: OpenQuestion[] = [];
  for (const { question, askedTick } of openSeatQuestions(world, player)) {
    const definition = script?.questions?.[question];
    if (definition === undefined) continue;
    open.push({
      question,
      askedTick,
      titleStringId: definition.titleStringId,
      textStringId: definition.textStringId ?? null,
      picture: definition.picture ?? null,
      answers: definition.answers.map((answer) => ({ stringId: answer.stringId, icon: answer.icon ?? null })),
    });
  }
  return open;
}
