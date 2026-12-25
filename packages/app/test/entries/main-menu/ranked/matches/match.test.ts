// @vitest-environment jsdom

import { Blob } from 'node:buffer';
import type { RankedMatch } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { RecordingWriter } from '@open-northland/net-protocol';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import { TICKS_PER_SECOND } from '@open-northland/sim';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  endingInFull,
  endingSentence,
  endingShort,
} from '../../../../../src/entries/main-menu/ranked/matches/words.js';
import * as replayPlay from '../../../../../src/entries/main-menu/saves/replay-play.js';
import * as pendingStore from '../../../../../src/view/runtime/save-load/pending-store.js';
import { accountId, MATCH, OGAR, openWindow, type Setting } from '../server.js';

const copy = messages().ranking;
const { said } = copy.match;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Without the marks that keep a name of another script to itself. */
const plain = (text: string): string => text.replace(/[\u2068\u2069]/g, '');

describe('how a match ended', () => {
  it('is told for every state, naming who did it and never the claim of one in review', () => {
    const named = { winner: 'Ogar', loser: 'Astrid' };
    const without = { winner: null, ending: null } as const;
    const cases: readonly (readonly [Partial<RankedMatch>, string, string])[] = [
      [{ ending: 'resigned' }, copy.endings.resigned, said.resigned],
      [{ ending: 'left' }, copy.endings.left, said.left],
      [{ ending: 'absent' }, copy.endings.absent, said.absent],
      [{ ending: 'defeat' }, copy.endings.defeat, said.defeat],
      [{ ending: 'map' }, copy.endings.map, said.map],
      [{ ending: 'operator' }, copy.endings.operator, said.operator],
      [{ ending: null }, copy.endings.differed, said.differed],
      // The server names an ending this game does not know.
      [{ ending: undefined }, '', said.won],
      [{ ...without, state: 'running' }, copy.states.running, said.running],
      [{ ...without, state: 'review' }, copy.states.review, said.review],
      [{ ...without, state: 'aborted' }, copy.states.aborted, said.aborted],
      [{ ...without, state: 'voided' }, copy.states.voided, said.voided],
      [{ winner: null, state: 'noResult', ending: 'server' }, copy.states.noResult, said.serverStopped],
      [{ winner: null, state: 'noResult', ending: 'absent' }, copy.states.noResult, said.bothAbsent],
      [{ winner: null, state: 'noResult', ending: 'defeat' }, copy.states.noResult, said.nobody],
    ];
    for (const [change, short, sentence] of cases) {
      const match = { ...MATCH, ...change };
      expect([endingShort(match), plain(endingSentence(match))]).toEqual([
        short,
        formatMessage(sentence, named),
      ]);
    }
  });
});

it('names the winner as well where a sentence stands alone', () => {
  const named = { winner: 'Ogar', loser: 'Astrid' };
  const whole = (change: Partial<RankedMatch>) => plain(endingInFull({ ...MATCH, ...change }));
  expect(whole({ ending: 'resigned' })).toBe(
    `${formatMessage(said.won, named)} ${formatMessage(said.resigned, named)}`,
  );
  expect(whole({ ending: 'defeat' })).toBe(formatMessage(said.defeat, named));
  expect(whole({ state: 'review' })).toBe(said.review);
});

const open = (match: RankedMatch, setting?: Setting, says: (path: string) => unknown = () => ({ match })) =>
  openWindow({ kind: 'match', id: match.id }, says, setting);
const status = (view: ReturnType<typeof open>) => view.text('.ranking-match__actions > .ranking-message')[0];

describe('a match page', () => {
  it('names the winner first with the points before and after', async () => {
    const view = open({ ...MATCH, weight: 0.5 });
    await vi.waitFor(() => expect(view.text('.ranking-side .ranking-player')).toEqual(['Ogar', 'Astrid']));
    expect(view.text('.ranking-facts dd')).toContain('×2');
    expect(view.text('.ranking-side__points')).toEqual(['1626+14', '1584−16']);
    expect(view.text('.ranking-match__told > .ranking-aside-line')[0]).toContain('50%');
  });

  it('tells the minutes the players sat there from the time in the game, as the result window writes it', async () => {
    const UNDER_AN_HOUR = 588;
    const view = open({ ...MATCH, tick: UNDER_AN_HOUR * TICKS_PER_SECOND });
    await vi.waitFor(() => expect(view.text('.ranking-facts dt')).toHaveLength(5));
    const facts = new Map(
      view.text('.ranking-facts dt').map((label, i) => [label, view.text('.ranking-facts dd')[i]]),
    );
    expect(facts.get(copy.columns.length)).toMatch(/12/);
    expect(facts.get(copy.match.clock)).toBe('0:09:48');
    const inWindow = formatMessage(messages().hud.matchSummary.captionTime, { time: '' }).trim();
    expect(copy.match.clock).toBe(inWindow);
    expect(copy.columns.length).not.toBe(inWindow);
  });

  it('says why there is no replay to watch', async () => {
    const launch = vi.fn();
    for (const [match, setting, reason] of [
      [{ ...MATCH, recorded: false }, { launch }, copy.replay.missing],
      [
        { ...MATCH, recorded: false, state: 'running', endedAt: null, winner: null },
        { launch },
        copy.replay.later,
      ],
      // Given up while the game loaded or counted down.
      [{ ...MATCH, recorded: false, ending: 'left', tick: 0 }, { launch }, copy.replay.unplayed],
      // The relay stopped, so nobody knows how far the match got.
      [{ ...MATCH, recorded: false, ending: 'server', tick: 0 }, { launch }, copy.replay.missing],
      [MATCH, { launch: null }, copy.replay.leaveFirst],
    ] as const) {
      const view = open(match, setting);
      await vi.waitFor(() => expect(status(view)).toBe(reason));
      expect(view.button(copy.replay.watch).disabled).toBe(true);
      view.close();
    }
  });

  describe('with a recording', () => {
    beforeEach(() => {
      window.history.replaceState(null, '', '/?api=http://server');
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      window.history.replaceState(null, '', '/');
    });

    /** The server's recording of the match, played on `version` of the game. */
    function serve(version: string, client = CLIENT_BUILD): void {
      const lines: string[] = [];
      const writer = new RecordingWriter((line) => lines.push(line), {
        match: MATCH.id,
        startedAt: Date.parse(MATCH.startedAt),
        session: mapSession(new URLSearchParams({ map: 'forest', seed: '1' }), []),
        players: [],
        identity: { client, version, content: 'a'.repeat(64), map: 'b'.repeat(64) },
      });
      writer.finish({ tick: 10, hash: null, at: Date.parse(MATCH.startedAt), outcome: {} });
      vi.stubGlobal('fetch', async () => new Response(lines.join('')));
      // jsdom's own has no `stream`, which the compression reads.
      vi.stubGlobal('Blob', Blob);
    }
    const watch = async () => {
      const launch = vi.fn();
      const view = open(MATCH, { launch });
      await vi.waitFor(() => expect(view.button(copy.replay.watch).disabled).toBe(false));
      view.button(copy.replay.watch).click();
      return { view, launch };
    };

    it('stages the replay and leaves for its map', async () => {
      serve(GAME_VERSION);
      vi.spyOn(replayPlay, 'lacksReplayMap').mockResolvedValue(false);
      const staged = vi.spyOn(pendingStore, 'storePendingReplay').mockResolvedValue(undefined);
      const { launch } = await watch();
      await vi.waitFor(() => expect(launch).toHaveBeenCalledOnce());
      expect(launch.mock.calls[0]?.[0]).toContain('map=forest');
      expect(staged).toHaveBeenCalledExactlyOnceWith(expect.anything(), MATCH.id);
    });

    it('names the version of a match played on another one instead of playing it', async () => {
      serve('0.1.2', 'other-build');
      const { view, launch } = await watch();
      const expected = formatMessage(copy.replay.otherVersion, { version: '0.1.2', own: GAME_VERSION });
      await vi.waitFor(() => expect(plain(status(view) ?? '')).toBe(expected));
      expect(launch).not.toHaveBeenCalled();
    });
  });

  it('takes a report of the other player from one signed in, and none from anybody else', async () => {
    const stranger = open(MATCH);
    await vi.waitFor(() => expect(stranger.text('.ranking-side')).toHaveLength(2));
    expect(() => stranger.button(copy.report.open)).toThrow();
    stranger.close();

    const bodies: unknown[] = [];
    let status204 = false;
    const view = openWindow(
      { kind: 'match', id: MATCH.id },
      (path, _, { body }) => {
        if (path !== `matches/${MATCH.id}/report`) return { match: MATCH };
        bodies.push(body);
        return status204 ? 204 : null;
      },
      { viewer: OGAR },
    );
    await vi.waitFor(() => view.button(copy.report.open));
    view.button(copy.report.open).click();
    expect(view.text('form h2')[0]).toContain('Astrid');
    [...view.root.querySelectorAll('label')]
      .find((label) => label.textContent === copy.report.reasons.abuse)
      ?.click();
    const send = (): void => view.root.querySelector('form')?.requestSubmit();
    send();
    await vi.waitFor(() => expect(view.text('form .ranking-message')).toEqual([copy.report.failed]));
    status204 = true;
    send();
    await vi.waitFor(() => expect(status(view)).toBe(copy.report.sent));
    expect(bodies.at(-1)).toEqual({ player: accountId(2), reason: 'abuse', note: '' });
    expect(view.button(copy.report.open).disabled).toBe(true);
  });
});
