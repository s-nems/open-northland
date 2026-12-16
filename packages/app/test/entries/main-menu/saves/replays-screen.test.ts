// @vitest-environment jsdom
import { IR_VERSION } from '@open-northland/data/ir-version';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CLIENT_BUILD, GAME_VERSION } from '../../../../src/build-version.js';
import * as mapsIndex from '../../../../src/content/map/maps-index.js';
import { replaysScreen } from '../../../../src/entries/main-menu/saves/replays-screen.js';
import { mapSession } from '../../../../src/game/match/session-url.js';
import { messages } from '../../../../src/i18n/index.js';
import * as pendingStore from '../../../../src/view/runtime/save-load/pending-store.js';
import { replayDocumentTextOf } from '../../../../src/view/runtime/save-load/replay.js';
import * as replayStore from '../../../../src/view/runtime/save-load/replay-store.js';
import * as worldNames from '../../../../src/view/runtime/save-load/world-names.js';

// jsdom lays nothing out, so it has no scrolling to do.
const scrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  vi.spyOn(mapsIndex, 'loadMapList').mockResolvedValue([
    { id: 'forest', fingerprint: 'b0'.repeat(32), minimap: false },
  ]);
  vi.spyOn(worldNames, 'worldNameIndex').mockResolvedValue(() => null);
});
afterEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Watch the screen's one recording, of a match on `mapId`: the status it ends on and whether the
 *  recording was staged and handed to its entry. */
async function watch(mapId: string) {
  const identity = { clientBuild: CLIENT_BUILD, gameVersion: GAME_VERSION, contentFingerprint: 'content' };
  const text = replayDocumentTextOf({
    savedAt: 1,
    startedAt: 1,
    irVersion: IR_VERSION,
    identity,
    mapFingerprint: null,
    stateHash: 'hash',
    descriptor: mapSession(new URLSearchParams({ map: mapId, seed: '1' }), []),
    fromTick: 0,
    untilTick: 10,
    initialSaveText: null,
    logText: '[]',
  });
  vi.spyOn(replayStore, 'browserReplayStore').mockReturnValue({
    list: async () => [{ id: 'one', name: 'one', mapId, untilTick: 10, seed: 1, savedAt: 1, ...identity }],
    read: async () => new TextEncoder().encode(text),
    write: async () => undefined,
    remove: async () => undefined,
  });
  const staged = vi.spyOn(pendingStore, 'storePendingReplay').mockResolvedValue(undefined);
  const launch = vi.fn();
  const screen = replaysScreen(() => undefined, launch);
  document.body.append(screen.element);
  const play = [...screen.element.querySelectorAll('button')].find(
    (button) => button.textContent === messages().saveList.replayPlay,
  );
  await vi.waitFor(() => expect(play?.disabled).toBe(false));
  play?.click();
  const status = () => screen.element.querySelector('.on-saves__status')?.textContent ?? '';
  // The flow shows the preparing line while it reads the recording, then its outcome.
  await vi.waitFor(() =>
    expect(
      launch.mock.calls.length > 0 || !['', messages().saveList.replayPreparing].includes(status()),
    ).toBe(true),
  );
  const shown = { status: status(), staged: staged.mock.calls.length, launched: launch.mock.calls.length };
  screen.dispose?.();
  return shown;
}

it('keeps a recording whose map the game does not hold on the screen, saying so', async () => {
  expect(await watch('d2719f3a-5b0c-4e11-9a44-0f6c8b7e2d15')).toEqual({
    status: messages().saveList.replayNoMap,
    staged: 0,
    launched: 0,
  });
  expect(await watch('forest')).toMatchObject({ staged: 1, launched: 1 });
});
