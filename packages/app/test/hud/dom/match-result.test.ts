// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import type { MatchRank } from '@open-northland/sim';
import { afterEach, expect, it, vi } from 'vitest';
import {
  createMatchResultOverlay,
  keepsPlayingAfterResult,
  type MatchResultOverlay,
  type MatchSummary,
  type MatchSummarySource,
  type ResultChat,
} from '../../../src/hud/dom/match-result.js';
import { createLinkLostScreen } from '../../../src/hud/dom/network/link-lost-screen.js';
import type { RankedResultSource } from '../../../src/hud/dom/ranked/result.js';
import { mountChatPanel } from '../../../src/view/net/chat-panel.js';

const overlays: MatchResultOverlay[] = [];
afterEach(() => {
  for (const overlay of overlays.splice(0)) overlay.dispose();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});
function setup(
  sharedClock: boolean,
  ranking: () => readonly MatchRank[] = () => [],
  {
    onLoad,
    playAgain,
    scriptedEnding,
    localPlayer = 0,
    playerNickOf,
    holdsSeat,
    recordReplay,
    summary,
    ranked,
    worldBehind,
    chat,
  }: {
    onLoad?: (back: () => void) => void;
    playAgain?: () => void;
    scriptedEnding?: boolean;
    localPlayer?: number | null;
    playerNickOf?: (player: number) => string | undefined;
    holdsSeat?: () => boolean;
    recordReplay?: () => Promise<'saved' | 'failed'>;
    summary?: MatchSummarySource;
    ranked?: RankedResultSource;
    worldBehind?: boolean;
    chat?: ResultChat;
  } = {},
) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const pause = vi.fn();
  const resume = vi.fn();
  const onQuit = vi.fn();
  const onContinue = vi.fn();
  const hud = document.createElement('div');
  document.body.append(hud);
  const overlay = createMatchResultOverlay({
    localPlayer,
    sharedClock,
    ranking,
    ...(scriptedEnding === undefined ? {} : { scriptedEnding }),
    seatNameOf: (player) => (player === 1 ? 'Ragnar' : undefined),
    playerNickOf,
    pause,
    resume,
    onQuit,
    onContinue,
    hud: { element: hud, currentScale: () => 1 },
    onOpen: vi.fn(),
    setCameraSuspended: vi.fn(),
    ...(onLoad !== undefined ? { onLoad } : {}),
    ...(playAgain !== undefined ? { playAgain: { scope: 'thisMap', start: playAgain } } : {}),
    ...(holdsSeat !== undefined ? { holdsSeat } : {}),
    ...(recordReplay !== undefined ? { recordReplay } : {}),
    ...(summary !== undefined ? { summary } : {}),
    ...(ranked !== undefined ? { ranked } : {}),
    ...(worldBehind !== undefined ? { worldBehind } : {}),
    ...(chat !== undefined ? { chat: () => chat } : {}),
  });
  overlays.push(overlay);
  const body = {
    buttons: () => [...document.querySelectorAll<HTMLButtonElement>('.on-result button')],
    get children() {
      return document.querySelectorAll('.on-result-backdrop');
    },
  };
  return { body, pause, resume, onQuit, onContinue, overlay, hud };
}

it('takes an open pick away, which would otherwise hold the page above the result', () => {
  const h = setup(false);
  const pick = document.createElement('dialog');
  pick.setAttribute('open', '');
  pick.addEventListener('cancel', () => pick.removeAttribute('open'));
  document.body.append(pick);
  h.overlay.announce('defeat');
  expect(h.body.children).toHaveLength(1);
  expect(pick.hasAttribute('open')).toBe(false);
});

it('lets a defeated player watch without pausing and inspect the map after the match ends', () => {
  const h = setup(true);
  h.overlay.announce('defeat');
  expect(h.body.buttons()).toHaveLength(2);
  h.body.buttons()[0]?.dispatchEvent(new Event('click'));
  expect(h.body.children).toHaveLength(0);
  expect(h.pause).not.toHaveBeenCalled();
  expect(h.resume).not.toHaveBeenCalled();
  h.overlay.finish('defeat');
  expect(h.body.children).toHaveLength(1);
  expect(h.body.buttons()).toHaveLength(2);
  h.overlay.finish('defeat');
  h.overlay.announce('victory');
  expect(h.body.children).toHaveLength(1);
  h.body.buttons()[1]?.click();
  expect(h.onQuit).toHaveBeenCalledOnce();
  expect(h.body.children).toHaveLength(0);
});

/** The line under the verdict. */
const facts = () => document.querySelector('.on-result__facts')?.textContent;

it('says once that the match is over: by a verdict beside the map and the time, or in the title', () => {
  const told = { localPlayer: null, summary: statistics };
  setup(false, () => [], told).overlay.finish('defeat');
  expect(facts()).toMatch(/^.+ · Map, 1:24$/);
  document.body.replaceChildren();
  setup(false, () => [], told).overlay.finish('undecided');
  expect(facts()).toBe('Map, 1:24');
});

it('defers campaign victory until the script finishes, and still reports a defeat immediately', () => {
  const won = setup(false, () => [], { scriptedEnding: true });
  won.overlay.onEvents([{ kind: 'playerWon', player: 0 }]);
  won.overlay.announce('victory');
  expect(won.body.children).toHaveLength(0);
  expect(won.pause).not.toHaveBeenCalled();
  won.overlay.setSuspended('missionBook', true);
  won.overlay.finish('victory');
  expect(won.overlay.isOpen()).toBe(false);
  won.overlay.setSuspended('missionBook', false);
  expect(document.querySelector('.on-result__title')?.textContent).toBe(messages().hud.matchWonTitle);
  expect(won.pause).toHaveBeenCalledOnce();
  expect(won.body.buttons().map((button) => button.textContent)).toEqual([
    messages().hud.matchContinue,
    messages().hud.returnToMenu,
  ]);
  expect(document.activeElement).toBe(won.body.buttons()[0]);
  won.body.buttons()[0]?.click();
  expect(won.onContinue).toHaveBeenCalledOnce();
  expect(won.onQuit).not.toHaveBeenCalled();
  expect(won.resume).toHaveBeenCalledOnce();
  won.overlay.finish('victory');
  expect(won.overlay.isOpen()).toBe(false);
  const lost = setup(false, () => [], { scriptedEnding: true });
  lost.overlay.onEvents([{ kind: 'playerDefeated', player: 0 }]);
  expect(lost.body.children).toHaveLength(1);
  expect(lost.pause).toHaveBeenCalledOnce();
  expect(lost.body.buttons()).toHaveLength(2);
  lost.body.buttons()[0]?.click();
  expect(lost.onContinue).toHaveBeenCalledOnce();
  expect(lost.onQuit).not.toHaveBeenCalled();
});

it('returns to the campaign menu without a confirmation after a scripted ending', () => {
  const h = setup(false, () => [], { scriptedEnding: true });
  h.overlay.finish('victory');
  h.body.buttons()[1]?.click();
  expect(h.onQuit).toHaveBeenCalledOnce();
  expect(h.onContinue).not.toHaveBeenCalled();
  expect(h.overlay.isOpen()).toBe(false);
});

it('lets a script that ends won missions exit after a victory, but not after a defeat the player watches', () => {
  const SCRIPT_ENDS_VICTORY = true;
  expect(keepsPlayingAfterResult('victory', false, SCRIPT_ENDS_VICTORY)).toBe(false);
  expect(keepsPlayingAfterResult('defeat', false, SCRIPT_ENDS_VICTORY)).toBe(true);
  expect(keepsPlayingAfterResult('undecided', false, SCRIPT_ENDS_VICTORY)).toBe(false);
  expect(keepsPlayingAfterResult('victory', false, !SCRIPT_ENDS_VICTORY)).toBe(true);
  expect(keepsPlayingAfterResult('undecided', true, SCRIPT_ENDS_VICTORY)).toBe(true);
});

it('shows a watcher the result once every person has a verdict, then the match end, as no seat of its own', () => {
  const h = setup(
    true,
    () => [
      { player: 1, outcome: 'defeat' },
      { player: 0, outcome: 'victory' },
    ],
    { localPlayer: null },
  );
  h.overlay.playersDecided('undecided');
  const rows = [...document.querySelectorAll<HTMLElement>('.on-result__rank')];
  expect(rows.map((row) => row.dataset.local)).toEqual([undefined, undefined]);
  h.body.buttons()[0]?.dispatchEvent(new Event('click'));
  h.overlay.playersDecided('undecided');
  expect(h.body.children).toHaveLength(0);
  h.overlay.finish('undecided');
  expect(h.body.children).toHaveLength(1);
});

it('shows a shared winner its victory once every person has a verdict, before the match ends', () => {
  const h = setup(true);
  h.overlay.onEvents([{ kind: 'playerWon', player: 0 }]);
  expect(h.body.children).toHaveLength(0);
  h.overlay.playersDecided('victory');
  expect(document.querySelector('.on-result')?.getAttribute('data-result')).toBe('victory');
});

it.each(['victory', 'defeat'] as const)(
  'continues a local %s without quitting and restores input',
  (outcome) => {
    const h = setup(false);
    h.overlay.announce(outcome);
    expect(h.hud.inert).toBe(true);
    expect(h.pause).toHaveBeenCalledOnce();
    expect(h.body.buttons()).toHaveLength(2);
    h.body.buttons()[0]?.dispatchEvent(new Event('click'));
    expect(h.resume).toHaveBeenCalledOnce();
    expect(h.onContinue).toHaveBeenCalledOnce();
    expect(h.onQuit).not.toHaveBeenCalled();
    expect(h.hud.inert).not.toBe(true);
    h.overlay.announce('victory');
    expect(h.body.children).toHaveLength(0);
  },
);

it('lets a seated player of a shared game keep playing with its seat, and a watcher only watch', () => {
  const copy = messages().hud;
  const h = setup(true, () => [], { holdsSeat: () => true });
  h.overlay.finish('victory');
  expect(h.body.buttons().map((button) => button.textContent)).toEqual([
    copy.matchContinue,
    copy.matchWatch,
    copy.returnToMenu,
  ]);
  expect(document.activeElement).toBe(h.body.buttons()[0]);
  h.body.buttons()[0]?.click();
  expect(h.onContinue).not.toHaveBeenCalled();
  expect(h.body.children).toHaveLength(0);

  const watcher = setup(true, () => [], { holdsSeat: () => false });
  watcher.overlay.finish('undecided');
  expect(watcher.body.buttons().map((button) => button.textContent)).toEqual([
    copy.matchWatch,
    copy.returnToMenu,
  ]);
});

it('keeps playing on Escape instead of giving the seat up to watch', () => {
  const h = setup(true, () => [], { holdsSeat: () => true });
  h.overlay.finish('defeat');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(h.onContinue).not.toHaveBeenCalled();
  expect(h.body.children).toHaveLength(0);
});

it('waits for server confirmation before showing shared victory', () => {
  const h = setup(true);
  h.overlay.announce('victory');
  expect(h.body.children).toHaveLength(0);
  h.overlay.finish('victory');
  expect(h.body.buttons()).toHaveLength(2);
  expect(h.pause).not.toHaveBeenCalled();
});

it.each([false, true])(
  'opens on the goal table verdict rather than the script announcement (shared clock: %s)',
  (sharedClock) => {
    for (const kind of ['playerWon', 'playerDefeated'] as const) {
      const h = setup(sharedClock);
      h.overlay.onEvents([{ kind, player: 0, scripted: true }]);
      expect(h.body.children).toHaveLength(0);
      h.overlay.onEvents([{ kind, player: 0, notificationAlreadySent: true }]);
      // A shared victory still waits for every person's verdict or the match end.
      const opens = kind === 'playerDefeated' || !sharedClock;
      expect(h.body.children).toHaveLength(opens ? 1 : 0);
      h.overlay.dispose();
    }
  },
);

it('keeps keyboard focus in the result, cancels leaving, and resumes with Escape', async () => {
  const h = setup(false);
  h.hud.tabIndex = 0;
  h.hud.focus();
  h.overlay.announce('defeat');
  const [stay, quit] = h.body.buttons();
  expect(document.activeElement).toBe(stay);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
  expect(document.activeElement).toBe(quit);
  quit?.click();
  expect(document.querySelector('.on-system-confirm')).not.toBeNull();
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await Promise.resolve();
  expect(h.onQuit).not.toHaveBeenCalled();
  expect(h.overlay.isOpen()).toBe(true);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(h.onContinue).toHaveBeenCalledOnce();
  expect(h.overlay.isOpen()).toBe(false);
  expect(document.activeElement).toBe(h.hud);
});

it('yields a pending result to connection loss and restores usable input after reconnect', () => {
  const h = setup(true);
  const lost = createLinkLostScreen({
    hud: { element: h.hud, currentScale: () => 1 },
    setCameraSuspended: vi.fn(),
    onLeave: vi.fn(),
  });
  try {
    h.overlay.announce('defeat');
    h.overlay.setSuspended('linkLost', true);
    lost.refresh({ kind: 'dropped', waitedSinceMs: 0 });
    expect(
      document.querySelector('.on-link-lost')?.closest<HTMLElement>('.on-system-backdrop')?.inert,
    ).not.toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(h.onContinue).not.toHaveBeenCalled();
    expect(h.overlay.isOpen()).toBe(false);
    // A terminal result can arrive during reconnect and supersede the pending defeat.
    h.overlay.finish('undecided');
    expect(h.overlay.isOpen()).toBe(false);
    lost.refresh(null);
    h.overlay.setSuspended('linkLost', false);
    expect(h.overlay.isOpen()).toBe(true);
    expect(h.hud.inert).toBe(true);
    h.body.buttons()[0]?.click();
    expect(h.onContinue).toHaveBeenCalledOnce();
    expect(h.hud.inert).not.toBe(true);
  } finally {
    lost.dispose();
  }
});

it('waits for the open mission book, so a closing briefing reads before the verdict', () => {
  const h = setup(false);
  h.overlay.setSuspended('missionBook', true);
  h.overlay.onEvents([{ kind: 'playerWon', player: 0 }]);
  expect(h.overlay.isOpen()).toBe(false);
  expect(h.pause).not.toHaveBeenCalled();
  h.overlay.setSuspended('missionBook', false);
  expect(h.overlay.isOpen()).toBe(true);
  // A page a later rule delivers takes the screen back, and the verdict returns once it is read.
  h.overlay.setSuspended('missionBook', true);
  expect(h.overlay.isOpen()).toBe(false);
  expect(h.hud.inert).not.toBe(true);
  h.overlay.setSuspended('linkLost', true);
  h.overlay.setSuspended('missionBook', false);
  expect(h.overlay.isOpen()).toBe(false);
  h.overlay.setSuspended('linkLost', false);
  expect(h.overlay.isOpen()).toBe(true);
  h.body.buttons()[0]?.click();
  expect(h.onContinue).toHaveBeenCalledOnce();
});

it('keeps a held result over a spectator look asked for while it waits', () => {
  const h = setup(false);
  h.overlay.setSuspended('missionBook', true);
  h.overlay.onEvents([{ kind: 'playerWon', player: 0 }]);
  h.overlay.peek();
  h.overlay.setSuspended('missionBook', false);
  expect(h.overlay.isOpen()).toBe(true);
  expect(document.querySelector('.on-result')?.textContent).not.toContain(messages().hud.matchPeekTitle);
});

it('offers loading after a local defeat and returns to the result when the load page closes', () => {
  const loadPage: { back?: () => void } = {};
  const openLoad = (back: () => void): void => {
    loadPage.back = back;
  };
  const won = setup(false, () => [], { onLoad: openLoad });
  won.overlay.announce('victory');
  expect(won.body.buttons()).toHaveLength(2);
  won.overlay.dispose();

  const h = setup(false, () => [], { onLoad: openLoad });
  h.overlay.announce('defeat');
  const copy = messages().hud;
  expect(h.body.buttons().map((button) => button.textContent)).toEqual([
    copy.matchContinue,
    copy.loadGame,
    copy.returnToMenu,
  ]);
  h.body.buttons()[1]?.click();
  expect(h.overlay.isOpen()).toBe(false);
  expect(h.onContinue).not.toHaveBeenCalled();
  expect(h.resume).toHaveBeenCalledOnce();
  loadPage.back?.();
  expect(h.overlay.isOpen()).toBe(true);
  expect(h.pause).toHaveBeenCalledTimes(2);
  h.overlay.dispose();
  loadPage.back?.();
  expect(h.overlay.isOpen()).toBe(false);
});

it('offers a lost local map again behind a confirmation, and not after a victory', async () => {
  const playAgain = vi.fn();
  const won = setup(false, () => [], { playAgain });
  won.overlay.announce('victory');
  expect(won.body.buttons()).toHaveLength(2);
  won.overlay.dispose();

  const h = setup(false, () => [], { onLoad: vi.fn(), playAgain });
  h.overlay.announce('defeat');
  const copy = messages().hud;
  expect(h.body.buttons().map((button) => button.textContent)).toEqual([
    copy.matchContinue,
    copy.playAgain,
    copy.loadGame,
    copy.returnToMenu,
  ]);
  h.body.buttons()[1]?.click();
  const question = document.querySelector('.on-system-confirm');
  expect(question?.textContent).toContain(copy.playAgainConfirm);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await Promise.resolve();
  expect(playAgain).not.toHaveBeenCalled();
  expect(h.overlay.isOpen()).toBe(true);

  h.body.buttons()[1]?.click();
  const yes = [...document.querySelectorAll<HTMLButtonElement>('.on-system-confirm button')].find(
    (button) => button.textContent === copy.playAgain,
  );
  yes?.click();
  await Promise.resolve();
  expect(playAgain).toHaveBeenCalledOnce();
  expect(h.onQuit).not.toHaveBeenCalled();
  expect(h.onContinue).not.toHaveBeenCalled();
  expect(h.overlay.isOpen()).toBe(false);
});

it('records the session once at the first decisive result, offering no control to do it by hand', async () => {
  const record = vi.fn(async () => 'saved' as const);
  const copy = messages().hud;
  const h = setup(false, () => [], { recordReplay: record });
  h.overlay.announce('victory');
  await vi.waitFor(() => expect(record).toHaveBeenCalledOnce());
  // The recording happens on its own; the result offers no save control for it.
  expect(h.body.buttons().map((button) => button.textContent)).toEqual([
    copy.matchContinue,
    copy.returnToMenu,
  ]);
  // A result shown again never starts a second recording.
  h.overlay.finish('victory');
  await Promise.resolve();
  expect(record).toHaveBeenCalledOnce();
});

it('gives a spectator a look at the match as it stands, with a way back alone that reopen never repeats', () => {
  const recordReplay = vi.fn(async () => 'saved' as const);
  const h = setup(false, () => [], { localPlayer: null, summary: statistics, recordReplay });
  const copy = messages().hud;
  h.overlay.peek();
  expect(document.querySelector('.test-summary')).not.toBeNull();
  expect(document.querySelector('.on-result__title')?.textContent).toBe(copy.matchPeekTitle);
  expect(h.body.buttons().map((button) => button.textContent)).toEqual([copy.matchWatch]);
  expect(h.pause).toHaveBeenCalledTimes(1);
  h.body.buttons()[0]?.click();
  expect(h.overlay.isOpen()).toBe(false);
  expect(h.resume).toHaveBeenCalledTimes(1);
  expect(h.overlay.hasShown()).toBe(false);
  expect(recordReplay).not.toHaveBeenCalled();
});

/** A ranked part whose verdict the relay may still change. */
function rankedPart() {
  const told = { title: 'Won' };
  const players = document.createElement('div');
  const table = document.createElement('button');
  const report = document.createElement('button');
  const ranked: RankedResultSource = {
    open: () => ({
      players,
      problem: document.createElement('div'),
      actions: [table],
      aside: [report],
      head: (caption) => ({
        title: told.title,
        outcome: 'victory',
        facts: `Bjorn surrendered · ${caption}`,
        aside: 'Season 1',
      }),
      score: () => '',
      refresh: () => undefined,
      dispose: () => undefined,
    }),
  };
  return { told, players, ranked };
}
const nothing = (): void => undefined;
function statistics(): MatchSummary {
  const element = document.createElement('div');
  element.className = 'test-summary';
  const caption = 'Map, 1:24';
  return {
    caption,
    element,
    actions: [],
    withRanking: true,
    fit: nothing,
    refresh: nothing,
    dispose: nothing,
  };
}
const escapeKey = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });

it('shows a ranked match’s players over the statistics, named by what the relay says of it', () => {
  const { told, players, ranked } = rankedPart();
  const ranking = () => [{ player: 0, outcome: 'victory' as const }];
  const redraw = vi.fn();
  const h = setup(true, ranking, { summary: () => ({ ...statistics(), refresh: redraw }), ranked });
  h.overlay.finish('victory');
  const content = document.querySelector('.on-result__content');
  expect([...(content?.children ?? [])]).toEqual([players, document.querySelector('.test-summary')]);
  expect(facts()).toBe('Bjorn surrendered · Map, 1:24');
  // The way back to the games is the one that Enter takes.
  const { toGames, map } = messages().rankedGame.result;
  expect(h.body.buttons().map((button) => button.textContent)).toEqual([toGames, '', map, '']);
  expect(document.activeElement?.textContent).toBe(toGames);
  told.title = 'Being checked';
  h.overlay.refresh();
  expect(redraw).toHaveBeenCalledOnce();
  expect(document.querySelector('.on-result__title')?.textContent).toBe('Being checked');
});

it('shows the result of a ranked match on the relay’s word alone, whatever the world tells', () => {
  const h = setup(true, () => [], { ranked: rankedPart().ranked });
  h.overlay.onEvents([{ kind: 'playerDefeated', player: 0 }]);
  h.overlay.announce('defeat');
  h.overlay.playersDecided('defeat');
  expect(h.overlay.isOpen()).toBe(false);
  h.overlay.setSuspended('missionBook', true);
  h.overlay.finish('defeat');
  expect(h.overlay.isOpen()).toBe(true);
});

it('takes the keyboard from a chat line being written without putting it on a way out', () => {
  const h = setup(true, () => [], { ranked: rankedPart().ranked });
  const line = document.createElement('input');
  h.hud.append(line);
  line.focus();
  h.overlay.finish('victory');
  const window = document.querySelector('.on-result');
  expect(document.activeElement).toBe(window);
  const tab = (shiftKey: boolean) =>
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true }));
  tab(true);
  expect(document.activeElement).toBe(h.body.buttons().at(-1));
  tab(false);
  expect(document.activeElement).toBe(h.body.buttons()[0]);
  document.dispatchEvent(escapeKey());
  expect(document.activeElement).toBe(line);
});

it('leaves the keys to a window opened over the result', () => {
  const h = setup(true, () => [], { ranked: rankedPart().ranked });
  h.overlay.finish('victory');
  const profile = document.createElement('dialog');
  profile.setAttribute('open', '');
  document.body.append(profile);
  const heard = vi.fn();
  window.addEventListener('keydown', heard, { once: true });
  profile.dispatchEvent(escapeKey());
  expect([heard.mock.calls.length, h.overlay.isOpen()]).toEqual([1, true]);
  profile.remove();
  document.body.dispatchEvent(escapeKey());
  expect(h.overlay.isOpen()).toBe(false);
});

it('stands until the player leaves where no world lies behind it', () => {
  const h = setup(true, () => [], { ranked: rankedPart().ranked, worldBehind: false });
  h.overlay.finish('undecided');
  document.body.dispatchEvent(escapeKey());
  expect(h.overlay.isOpen()).toBe(true);
  const { toGames } = messages().rankedGame.result;
  expect(h.body.buttons().map((button) => button.textContent)).toEqual([toGames, '', '']);
});

/** The game's chat under the result, and its line. */
function chatted(deps: { readonly said?: string[]; readonly ranked?: RankedResultSource } = {}) {
  const chat = mountChatPanel({
    scale: () => 1,
    beam: () => ({ x: 0, y: 0, w: 0, h: 0 }),
    onSend: (text) => deps.said?.push(text),
  });
  const h = setup(true, () => [], { chat, ...(deps.ranked === undefined ? {} : { ranked: deps.ranked }) });
  const line = document.querySelector('input');
  if (line === null) throw new Error('no chat line');
  const press = (key: string) =>
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  return { ...h, chat, line, press, frame: () => document.querySelector<HTMLElement>('.on-result') };
}

it('opens the game’s chat on Enter, and puts it away on Escape before itself', () => {
  const said: string[] = [];
  const h = chatted({ said, ranked: rankedPart().ranked });
  h.overlay.finish('victory');
  h.press('Enter');
  expect(document.activeElement).toBe(h.line);
  h.line.value = 'Good game';
  h.press('Enter');
  expect([said, h.chat.typing(), document.activeElement]).toEqual([['Good game'], false, h.frame()]);
  // A Tab leads from the line into the window, and Escape still finds the line open.
  h.press('Enter');
  h.press('Tab');
  expect(document.activeElement).toBe(h.body.buttons()[0]);
  h.press('Escape');
  expect([h.chat.typing(), h.overlay.isOpen()]).toEqual([false, true]);
  h.press('Escape');
  expect([h.onContinue.mock.calls.length, h.overlay.isOpen()]).toEqual([1, false]);
});

it('keeps a chat line being written as it comes and as it goes', () => {
  const h = chatted();
  h.chat.open();
  h.line.value = 'Good ga';
  h.overlay.finish('victory');
  expect([document.activeElement, h.line.value]).toEqual([h.line, 'Good ga']);
  expect(h.line.closest('[inert]')).toBeNull();
  h.body.buttons()[0]?.click();
  expect(h.overlay.isOpen()).toBe(false);
  expect([document.activeElement, h.line.value]).toEqual([h.line, 'Good ga']);
});

it('leaves Enter to a button gone to by the keys, and to the chat after one pressed with the mouse', () => {
  const h = chatted({ ranked: rankedPart().ranked });
  h.overlay.finish('victory');
  const replay = h.body.buttons()[1];
  replay?.focus();
  h.press('Enter');
  expect(h.chat.typing()).toBe(false);
  replay?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  h.press('Enter');
  expect(h.chat.typing()).toBe(true);
});

it('leaves Enter to the question before leaving, and gives it to the chat once that is declined', () => {
  const h = chatted();
  h.overlay.playersDecided('undecided');
  const quit = h.body.buttons()[1];
  quit?.focus();
  quit?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  expect(document.querySelector('.on-system-confirm')?.contains(document.activeElement)).toBe(true);
  h.press('Enter');
  expect(h.chat.typing()).toBe(false);
  h.press('Escape');
  h.press('Enter');
  expect(h.chat.typing()).toBe(true);
});

it('leaves Enter to the chat over the map, whatever button of the HUD had the keys before', () => {
  const h = chatted();
  const button = document.createElement('button');
  h.hud.append(button);
  button.focus();
  h.overlay.finish('victory');
  h.press('Escape');
  h.press('Enter');
  expect(h.chat.typing()).toBe(true);
});
