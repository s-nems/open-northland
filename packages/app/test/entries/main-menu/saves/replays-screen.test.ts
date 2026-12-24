// @vitest-environment jsdom

import * as mapsIndex from '@open-northland/content/map/maps-index';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { formatMessage, messages } from '@open-northland/i18n';
import { RecordingWriter } from '@open-northland/net-protocol';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import { mapSession } from '@open-northland/world/game/match/session-url';
import { replayDocumentTextOf } from '@open-northland/world/session/save-files/replay';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { replaysScreen } from '../../../../src/entries/main-menu/saves/replays-screen.js';
import * as pendingStore from '../../../../src/view/runtime/save-load/pending-store.js';
import * as replayStore from '../../../../src/view/runtime/save-load/replay-store.js';
import * as worldNames from '../../../../src/view/runtime/save-load/world-names.js';

beforeEach(() => {
  vi.spyOn(mapsIndex, 'loadMapList').mockResolvedValue([
    { id: 'forest', fingerprint: 'b0'.repeat(32), minimap: false },
  ]);
  vi.spyOn(worldNames, 'worldNameIndex').mockResolvedValue(() => null);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const identity = { clientBuild: CLIENT_BUILD, gameVersion: GAME_VERSION, contentFingerprint: 'content' };

/** The recording of a match on `mapId`, as its file holds it. */
function recordingText(mapId: string): string {
  return replayDocumentTextOf({
    savedAt: 1,
    startedAt: 1,
    irVersion: IR_VERSION,
    identity,
    mapFingerprint: null,
    roomMapFingerprint: null,
    roomContentFingerprint: null,
    stateHash: 'hash',
    descriptor: mapSession(new URLSearchParams({ map: mapId, seed: '1' }), []),
    players: [],
    chat: [],
    untilTick: 10,
    initialSaveText: null,
    logKind: 'applied',
    logText: '[]',
  });
}

/** Watch the screen's one recording, of a match on `mapId`: the status it ends on and whether the
 *  recording was staged and handed to its entry. */
async function watch(mapId: string) {
  const text = recordingText(mapId);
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

/** Import `text` as a replay file into a store that takes no more bytes: the status it ends on. */
async function importIntoFullStore(text: string): Promise<string> {
  vi.spyOn(replayStore, 'browserReplayStore').mockReturnValue({
    list: async () => [],
    read: async () => null,
    write: () => Promise.reject(new DOMException('full', 'QuotaExceededError')),
    remove: async () => undefined,
  });
  vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
    const file = { name: 'match.json', arrayBuffer: async () => new TextEncoder().encode(text).buffer };
    Object.defineProperty(this, 'files', { value: [file] });
    this.dispatchEvent(new Event('change'));
  });
  const screen = replaysScreen(() => undefined, vi.fn());
  document.body.append(screen.element);
  const buttons = [...screen.element.querySelectorAll('button')];
  buttons.find((button) => button.textContent === messages().saveList.import)?.click();
  const status = () => screen.element.querySelector('.on-saves__status')?.textContent ?? '';
  await vi.waitFor(() => expect(status()).not.toBe(''));
  screen.dispose?.();
  return status();
}

it('tells a recording that does not fit the storage from a file that is no recording', async () => {
  expect(await importIntoFullStore(recordingText('forest'))).toBe(messages().hud.loadErrors.storage);
  expect(await importIntoFullStore('{}')).toBe(messages().saveList.replayCorrupt);
});

it('names the version that played a relay’s recording this build cannot turn into a replay', async () => {
  const { localSeat: _localSeat, ...session } = mapSession(
    new URLSearchParams({ map: 'forest', seed: '1' }),
    [],
  );
  const lines: string[] = [];
  new RecordingWriter((line) => lines.push(line), {
    match: 'm1',
    startedAt: 1,
    session,
    players: [],
    identity: { client: 'other', version: '9.9.9', content: 'a'.repeat(64), map: 'b'.repeat(64) },
  }).finish({ at: 2, tick: 10, hash: null, outcome: null });
  expect(await importIntoFullStore(lines.join(''))).toBe(
    formatMessage(messages().saveList.replayOtherVersion, { version: '9.9.9' }),
  );
});
