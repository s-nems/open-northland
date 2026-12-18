import type { World } from '../../ecs/world.js';
import { defineWorldSingleton } from '../../ecs/world-singleton.js';

/** By seat, the questions of the map's script the seat was asked and has not answered, in asking order. */
const questions = defineWorldSingleton<{ open: Map<number, number[]> }>('Questions', 'players', () => ({
  open: new Map(),
}));

export const Questions = questions.component;

const NONE: readonly number[] = [];

/** The questions `player` has open, in the order they were asked. */
export function openSeatQuestions(world: World, player: number): readonly number[] {
  return questions.read(world).open.get(player) ?? NONE;
}

/** Every seat with an open question and its questions, ascending by seat. */
export function everyOpenQuestion(
  world: World,
): { readonly player: number; readonly questions: readonly number[] }[] {
  return [...questions.read(world).open]
    .map(([player, open]) => ({ player, questions: [...open] }))
    .sort((a, b) => a.player - b.player);
}

/** Ask `player` question `question`; false where the seat has it open already. */
export function openSeatQuestion(world: World, question: number, player: number): boolean {
  if (openSeatQuestions(world, player).includes(question)) return false;
  questions.write(world, (table) => {
    const open = table.open.get(player);
    if (open === undefined) table.open.set(player, [question]);
    else open.push(question);
  });
  return true;
}

/** Take `question` from those `player` has open; false where the seat did not have it. */
export function closeSeatQuestion(world: World, question: number, player: number): boolean {
  if (!openSeatQuestions(world, player).includes(question)) return false;
  questions.write(world, (table) => {
    const left = (table.open.get(player) ?? []).filter((each) => each !== question);
    if (left.length === 0) table.open.delete(player);
    else table.open.set(player, left);
  });
  return true;
}
