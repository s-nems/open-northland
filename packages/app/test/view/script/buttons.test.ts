// @vitest-environment jsdom

import { type PlayerCommand, type ShownButton, TICKS_PER_SECOND } from '@open-northland/sim';
import { DEFAULT_KEY_BINDINGS } from '@open-northland/ui/keybindings';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountScriptButtons, type ScriptButtons } from '../../../src/view/script/buttons.js';

const SEAT = 0;
const OTHER_SEAT = 1;
const CALL = 4;
const GIFT = 7;
const WOOD = 3;
const TEXTS: Readonly<Record<number, string>> = { 1: 'Call', 2: 'Gift', 3: 'Not yet' };

const shown = (button: number, over: Partial<ShownButton> = {}): ShownButton => ({
  button,
  stringId: 1,
  hintStringId: null,
  icon: 'horn',
  pinned: false,
  locked: false,
  lockStringId: null,
  readyTick: 0,
  cost: [],
  payable: true,
  ...over,
});

let mounted: ScriptButtons | null = null;
afterEach(() => {
  mounted?.dispose();
  mounted = null;
  document.body.replaceChildren();
});

async function mount(first: readonly ShownButton[], canCommand = true, modalOpen = false) {
  let held = first;
  const submitted: PlayerCommand[] = [];
  const cues: string[] = [];
  const shownButtons = vi.fn((_player: number) => Promise.resolve(held));
  const buttons = mountScriptButtons({
    plane: document.body,
    host: { shownButtons },
    seat: () => SEAT,
    canCommand: () => canCommand,
    modalOpen: () => modalOpen,
    mapText: (id) => TEXTS[id],
    goodLabel: (good) => (good === WOOD ? 'wood' : undefined),
    submit: (command) => submitted.push(command),
    bindings: DEFAULT_KEY_BINDINGS,
    cue: (cue) => cues.push(cue),
  });
  mounted = buttons;
  let tick = 0;
  /** A frame after the host's answer landed. */
  const frame = async (): Promise<void> => {
    await Promise.resolve();
    buttons.frame(++tick);
  };
  await frame();
  const control = (button: number) =>
    document.querySelector<HTMLElement>(`.on-acts [data-button="${button}"]`);
  return {
    buttons,
    submitted,
    cues,
    shownButtons,
    frame,
    control,
    hold: (next: readonly ShownButton[]) => {
      held = next;
    },
  };
}

describe("the buttons a map shows the viewer's seat", () => {
  it('lists them and sends a press of one that takes it, refusing a locked one', async () => {
    const view = await mount([
      shown(CALL, { stringId: 1 }),
      shown(GIFT, { stringId: 2, locked: true, lockStringId: 3 }),
    ]);
    expect(view.control(CALL)?.textContent).toContain('Call');
    expect(view.control(GIFT)?.getAttribute('data-tip')).toBe('Not yet');
    view.control(CALL)?.click();
    view.control(GIFT)?.click();
    expect(view.submitted).toEqual([{ kind: 'pressButton', player: SEAT, button: CALL }]);
    expect(view.cues).toEqual(['confirm', 'fail']);
  });

  it('greys every button of a viewer who may give no orders, names no key and sends nothing', async () => {
    const view = await mount([shown(CALL, { pinned: true })], false);
    expect(view.control(CALL)?.getAttribute('aria-disabled')).toBe('true');
    expect(view.control(CALL)?.querySelector('kbd')).toBeNull();
    expect(view.control(CALL)?.getAttribute('data-tip') ?? '').toBe('');
    view.control(CALL)?.click();
    expect(view.submitted).toEqual([]);
  });

  it('counts a wait down by the game second and takes a press once it is over', async () => {
    const readyTick = 2 * TICKS_PER_SECOND + 1;
    const view = await mount([shown(CALL, { readyTick })]);
    const read: string[] = [];
    // The first frame ran on tick 1; one frame a tick up to the ready one.
    for (let tick = 1; tick <= readyTick; tick++) {
      if (tick > 1) await view.frame();
      const wait = view.control(CALL)?.querySelector('.on-act__wait')?.textContent ?? '';
      if (read.at(-1) !== wait) read.push(wait);
    }
    expect(read).toEqual(['00:02', '00:01', '']);
    view.control(CALL)?.click();
    expect(view.submitted).toEqual([{ kind: 'pressButton', player: SEAT, button: CALL }]);
  });

  it("reads the list again when the seat's buttons change, never for another seat's", async () => {
    const view = await mount([shown(CALL)]);
    view.hold([]);
    view.buttons.onEvents([{ kind: 'missionButtons', seat: OTHER_SEAT }]);
    await view.frame();
    expect(view.shownButtons).toHaveBeenCalledTimes(1);
    view.buttons.onEvents([{ kind: 'missionButtons', seat: SEAT }]);
    await view.frame();
    expect(document.querySelector<HTMLElement>('.on-acts')?.hidden).toBe(true);
  });

  it('shows a cost, refuses a press the stock cannot pay and reads the stock again as the game runs', async () => {
    const priced = (onHand: number) =>
      shown(GIFT, { cost: [{ good: WOOD, amount: 5, onHand }], payable: onHand >= 5 });
    const view = await mount([priced(4)]);
    expect(view.control(GIFT)?.textContent).toContain('5 wood');
    view.control(GIFT)?.click();
    expect(view.submitted).toEqual([]);
    view.hold([priced(5)]);
    // No event tells of the stock: the list is read again within a game second.
    for (let frames = 0; frames < 14; frames++) await view.frame();
    view.control(GIFT)?.click();
    expect(view.submitted).toEqual([{ kind: 'pressButton', player: SEAT, button: GIFT }]);
  });

  it('presses nothing by key while a window owns the keyboard', async () => {
    const view = await mount([shown(GIFT, { pinned: true })], true, true);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'F1', shiftKey: true }));
    expect(view.submitted).toEqual([]);
  });

  it('keeps the pinned ones as a row of pictures and presses them by their keys', async () => {
    const view = await mount([shown(CALL), shown(GIFT, { pinned: true })]);
    document.querySelector<HTMLElement>('.on-acts [data-fold]')?.click();
    expect(view.control(CALL)).toBeNull();
    expect(view.control(GIFT)?.getAttribute('aria-label')).toBe('Call');
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'F1', shiftKey: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'F2', shiftKey: true }));
    expect(view.submitted).toEqual([{ kind: 'pressButton', player: SEAT, button: GIFT }]);
  });

  it('opens the folded sheet for a button the seat did not hold before, not for one that left', async () => {
    const view = await mount([shown(CALL), shown(GIFT)]);
    const fold = () => document.querySelector<HTMLElement>('.on-acts [data-fold]');
    const reread = async (next: readonly ShownButton[]): Promise<void> => {
      view.hold(next);
      view.buttons.onEvents([{ kind: 'missionButtons', seat: SEAT }]);
      await view.frame();
    };
    fold()?.click();
    await reread([shown(CALL)]);
    expect(fold()?.getAttribute('aria-expanded')).toBe('false');
    await reread([shown(CALL), shown(GIFT)]);
    expect(fold()?.getAttribute('aria-expanded')).toBe('true');
    expect(view.control(GIFT)?.textContent).toContain('Call');
  });
});
