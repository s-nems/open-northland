import type { DeepReadonly, World } from '../../ecs/world.js';
import { defineWorldSingleton } from '../../ecs/world-singleton.js';

/** One question a seat was asked and has not answered. */
export interface AskedQuestion {
  /** The question's index in the script's questions. */
  question: number;
  /** The tick a rule asked it, which tells this asking from an earlier one of the same question. */
  askedTick: number;
}

/** By seat, the questions of the map's script the seat has open, in asking order. */
const questions = defineWorldSingleton<{ open: Map<number, AskedQuestion[]> }>(
  'Questions',
  'players',
  () => ({
    open: new Map(),
  }),
);

export const Questions = questions.component;

const NONE: readonly AskedQuestion[] = [];

/** The questions `player` has open, in the order they were asked. */
export function openSeatQuestions(world: World, player: number): DeepReadonly<AskedQuestion[]> {
  return questions.read(world).open.get(player) ?? NONE;
}

const holds = (open: DeepReadonly<AskedQuestion[]>, question: number): boolean =>
  open.some((each) => each.question === question);

/** Every seat with an open question and its questions, ascending by seat. */
export function everyOpenQuestion(
  world: World,
): { readonly player: number; readonly questions: readonly number[] }[] {
  return [...questions.read(world).open]
    .map(([player, open]) => ({ player, questions: open.map((each) => each.question) }))
    .sort((a, b) => a.player - b.player);
}

/** Ask `player` question `question` at `tick`; false where the seat has it open already. */
export function openSeatQuestion(world: World, question: number, player: number, tick: number): boolean {
  if (holds(openSeatQuestions(world, player), question)) return false;
  questions.write(world, (table) => {
    const asked = { question, askedTick: tick };
    const open = table.open.get(player);
    if (open === undefined) table.open.set(player, [asked]);
    else open.push(asked);
  });
  return true;
}

/** Take `question` from those `player` has open; false where the seat did not have it. */
export function closeSeatQuestion(world: World, question: number, player: number): boolean {
  if (!holds(openSeatQuestions(world, player), question)) return false;
  questions.write(world, (table) => {
    const left = (table.open.get(player) ?? []).filter((each) => each.question !== question);
    if (left.length === 0) table.open.delete(player);
    else table.open.set(player, left);
  });
  return true;
}
