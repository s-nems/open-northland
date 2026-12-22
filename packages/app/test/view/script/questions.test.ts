// @vitest-environment jsdom

import type { OpenQuestion, PlayerCommand } from '@open-northland/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountScriptQuestions, type ScriptQuestions } from '../../../src/view/script/questions.js';

const SEAT = 2;
const DRUID = 4;

const ELDER = 5;
const ASKED_TICK = 30;
const TEXTS: Readonly<Record<number, string>> = {
  1: 'The druid',
  2: 'What do you ask for?',
  3: 'Swords',
  4: 'Bows',
  5: 'The elder',
};

const druid: OpenQuestion = {
  question: DRUID,
  askedTick: ASKED_TICK,
  titleStringId: 1,
  textStringId: 2,
  picture: 'a1',
  answers: [
    { stringId: 3, icon: 'sword' },
    { stringId: 4, icon: null },
  ],
};

const elder: OpenQuestion = {
  question: ELDER,
  askedTick: ASKED_TICK,
  titleStringId: 5,
  textStringId: null,
  picture: null,
  answers: [{ stringId: 3, icon: null }],
};

let mounted: ScriptQuestions | null = null;
afterEach(() => {
  mounted?.dispose();
  mounted = null;
  document.body.replaceChildren();
});

async function mount(first: readonly OpenQuestion[], canCommand = true) {
  let open = first;
  const submitted: PlayerCommand[] = [];
  const holds: boolean[] = [];
  const questions = mountScriptQuestions({
    plane: document.body,
    host: { openQuestions: vi.fn(() => Promise.resolve(open)) },
    seat: () => SEAT,
    canCommand: () => canCommand,
    mapText: (id) => TEXTS[id],
    pictureUrl: (asset) => `/maps/${asset}.webp`,
    submit: (command) => submitted.push(command),
    hold: (held) => holds.push(held),
    cue: () => {},
  });
  mounted = questions;
  const frame = async (): Promise<void> => {
    await Promise.resolve();
    questions.frame();
  };
  await frame();
  return {
    questions,
    submitted,
    holds,
    frame,
    /** The seat's open questions from now on, told as the sim tells it. */
    async tell(next: readonly OpenQuestion[]) {
      open = next;
      questions.onEvents([{ kind: 'missionQuestions', seat: SEAT }]);
      await frame();
    },
    window: () => document.querySelector<HTMLElement>('.on-window--map-question'),
    title: () => document.querySelector('.on-window--map-question .on-window__title')?.textContent,
    later: () => document.querySelector<HTMLElement>('.on-window--map-question .on-window__close')?.click(),
    pending: () => document.querySelector<HTMLElement>('.on-map-question-pending'),
    answer: (at: number) => document.querySelector<HTMLElement>(`[data-answer="${at}"]`),
  };
}

describe('the questions a map asks the viewer', () => {
  it('opens a new question before the player, holds the game and sends the answer', async () => {
    const view = await mount([]);
    expect(view.window()).toBeNull();
    await view.tell([druid]);
    expect(view.window()?.hidden).toBe(false);
    expect(view.window()?.textContent).toContain('What do you ask for?');
    expect(view.window()?.querySelector('img')?.getAttribute('src')).toBe('/maps/a1.webp');
    expect(view.holds).toEqual([true]);
    view.answer(1)?.click();
    expect(view.submitted).toEqual([{ kind: 'answerQuestion', player: SEAT, question: DRUID, answer: 1 }]);
    // Until the game tells of the answer the question neither stands open nor waits behind its mark.
    await view.frame();
    expect(view.window()?.hidden).toBe(true);
    expect(view.pending()).toBeNull();
    await view.tell([]);
    expect(view.window()?.hidden).toBe(true);
    expect(view.holds).toEqual([true, false]);
    expect(view.pending()).toBeNull();
  });

  it('leaves a question shut without an answer waiting behind its mark, which opens it again', async () => {
    const view = await mount([druid]);
    view.later();
    await view.frame();
    expect(view.window()?.hidden).toBe(true);
    expect(view.pending()?.hidden).toBe(false);
    expect(view.holds).toEqual([true, false]);
    // The same questions read again open nothing by themselves.
    await view.tell([druid]);
    expect(view.window()?.hidden).toBe(true);
    view.pending()?.click();
    await view.frame();
    expect(view.window()?.hidden).toBe(false);
    expect(view.submitted).toEqual([]);
  });

  it('keeps an answered asking shut while reads still list it, and opens a later asking as new', async () => {
    const view = await mount([druid]);
    view.answer(0)?.click();
    // Read before the answer reached the game: the asking still stands there.
    await view.tell([druid]);
    expect(view.window()?.hidden).toBe(true);
    expect(view.pending()).toBeNull();
    await view.tell([{ ...druid, askedTick: ASKED_TICK + 1 }]);
    expect(view.window()?.hidden).toBe(false);
    expect(view.submitted).toHaveLength(1);
  });

  it('puts the next waiting question up after an answer, and none after one put off', async () => {
    const view = await mount([druid, elder]);
    expect(view.title()).toBe('The druid');
    view.later();
    await view.frame();
    expect(view.window()?.hidden).toBe(true);
    view.pending()?.click();
    await view.frame();
    view.answer(1)?.click();
    await view.frame();
    expect(view.window()?.hidden).toBe(false);
    expect(view.title()).toBe('The elder');
    expect(view.submitted).toEqual([{ kind: 'answerQuestion', player: SEAT, question: DRUID, answer: 1 }]);
  });

  it('leaves the keyboard in a field being typed into when a rule asks, and takes it when the player opens', async () => {
    const view = await mount([]);
    const chat = document.body.appendChild(document.createElement('input'));
    chat.focus();
    await view.tell([druid]);
    expect(view.window()?.hidden).toBe(false);
    expect(document.activeElement).toBe(chat);
    view.later();
    await view.frame();
    view.pending()?.click();
    await view.frame();
    expect(document.activeElement).toBe(view.answer(0));
  });

  it('neither opens nor holds a question for a viewer who gives no orders, whose mark shows it greyed', async () => {
    const view = await mount([], false);
    await view.tell([druid]);
    expect(view.window()).toBeNull();
    view.pending()?.click();
    await view.frame();
    expect(view.window()?.hidden).toBe(false);
    expect(view.answer(0)?.getAttribute('aria-disabled')).toBe('true');
    view.answer(0)?.click();
    expect(view.submitted).toEqual([]);
    expect(view.holds).toEqual([]);
  });
});
