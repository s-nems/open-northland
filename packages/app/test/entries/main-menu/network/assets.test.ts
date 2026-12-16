import { MapScriptUnreadable } from '@open-northland/content/map/loader';
import { MapRefusedError } from '@open-northland/content/map/refusal-text';
import {
  type RoomMapTransferOptions,
  type VerifiedMapDocuments,
  verifyMapDocuments,
} from '@open-northland/content/transfer/index';
import { setActiveLocale } from '@open-northland/i18n';
import { createSavedSessionMetadata, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { encodeTerrain, type StageRefusals } from '@open-northland/map-format';
import { RelayClient } from '@open-northland/net-client';
import { type LobbyCompatibility, PROTOCOL_VERSION, type RoomView } from '@open-northland/net-protocol';
import { exportSaveGame, type SaveGame, Simulation } from '@open-northland/sim';
import { describe, expect, it, vi } from 'vitest';
import { scriptDocument } from '../../../../../content/test/support/catalog-maps.js';
import { decodedTerrain } from '../../../../../content/test/support/world-maps.js';
import { testContent } from '../../../../../sim/test/fixtures/content.js';
import { roomAssets } from '../../../../src/entries/main-menu/network/assets.js';

const IDENTITY = { fingerprint: 'c'.repeat(64), tick: 0 };
/** An 8 x 8 meadow map's terrain document, as served. */
const FOREST = JSON.parse(JSON.stringify(encodeTerrain(decodedTerrain(8, 8))));
const MAP = verifyMapDocuments('forest', FOREST, null);
const REPORT: LobbyCompatibility = {
  content: 'a'.repeat(64),
  map: MAP.fingerprint,
  client: 'test',
  version: 'dev',
  protocol: PROTOCOL_VERSION,
  save: null,
};
const SAVE = exportSaveGame(new Simulation({ seed: 1, content: testContent() }), { mapId: MAP.mapId });
const BLOB = { kind: 'blob', type: 'initialSave', from: 'Ania', tick: 0, bytes: 'AAAA' } as const;

function room(id = 'room'): RoomView {
  return {
    id,
    state: 'lobby',
    creator: 'Ania',
    locked: false,
    settings: {
      name: 'Forest',
      world: { kind: 'map', mapId: MAP.mapId },
      seed: 1,
      rules: NO_RULE_OVERRIDES,
      speed: 1,
      initialSave: IDENTITY,
    },
    seats: [
      {
        player: 0,
        mode: 'human',
        claimable: true,
        offers: ['idle', 'computer', 'absent'],
        color: 0,
        nick: 'Ania',
        ready: false,
      },
    ],
    members: [
      {
        nick: 'Ania',
        seat: 0,
        connected: true,
        compatibility: null,
        load: null,
        loading: null,
        roundTripMs: null,
        delayTicks: null,
        behindTicks: 0,
      },
    ],
  };
}
function deferredSave() {
  let resolve: (save: SaveGame) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<SaveGame>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

/** The content a verified map's script lowers over. */
const CONTENT = { tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' as const }] };

function harness(
  verify = vi.fn(async () => SAVE),
  content = async () => CONTENT,
  refusal: (handle: VerifiedMapDocuments) => Promise<StageRefusals | null> = async () => null,
) {
  const client = new RelayClient({
    token: 'token-0123456789abcdef',
    nick: 'Ania',
    world: { open: async () => null, restore: async () => null },
  });
  const sent: unknown[] = [];
  client.attach((message) => sent.push(message));
  const failed = vi.fn();
  const load = vi.fn(async () => REPORT);
  const validate = vi.fn(async () => ({
    ...NO_RULE_OVERRIDES,
    fog: 0 as const,
    progression: true,
    needs: true,
    alliedVision: false,
    papers: true,
  }));
  let delivered: RoomMapTransferOptions['onVerified'] = () => undefined;
  const transfer = {
    prepare: vi.fn(),
    observe: vi.fn(),
    observeBlob: vi.fn(),
    retry: vi.fn(),
    verified: (): VerifiedMapDocuments | null => null,
    dispose: vi.fn(),
  };
  const changed = vi.fn();
  const assets = roomAssets(
    client,
    failed,
    {
      transfer: (options) => {
        delivered = options.onVerified;
        return transfer;
      },
      compatibility: load,
      verifySave: verify,
      validateSave: validate,
      content,
      refusal,
    },
    changed,
  );
  return {
    assets,
    changed,
    sent,
    failed,
    load,
    validate,
    transfer,
    deliver: (map: VerifiedMapDocuments | null) => delivered(map),
  };
}

describe('room assets coordinator', () => {
  it('exposes transferred hidden slots without a local map listing and repaints the room', async () => {
    const h = harness();
    h.assets.observe(room());
    const script = scriptDocument('forest', {
      seats: [
        { seat: 0, control: 'human', tribe: 'viking', color: 'blue' },
        { seat: 6, control: 'none', tribe: 'viking', color: 'red' },
      ],
      lobby: { offers: [], hidden: [6] },
    });
    h.deliver(verifyMapDocuments('forest', FOREST, script));
    await settle();
    expect(h.assets.mapSlots()?.map((slot) => [slot.player, slot.hidden])).toEqual([
      [0, false],
      [6, true],
    ]);
    expect(h.changed).toHaveBeenCalledOnce();
    h.assets.observe(null);
    expect(h.assets.mapSlots()).toBeNull();
  });
  it('takes no map the game would refuse, and says why to this member', async () => {
    setActiveLocale('pol');
    const missing: StageRefusals = {
      stage: 'parse',
      refusals: [{ reason: 'parse.missingDocument', params: {}, document: 'meta', subMap: null, path: [] }],
      omitted: 0,
    };
    const h = harness(undefined, undefined, async () => missing);
    h.assets.observe(room());
    h.deliver(MAP);
    await settle();
    expect(h.assets.verifiedMap()).toBeNull();
    const [said] = h.failed.mock.calls[0] ?? [];
    expect(said).toBeInstanceOf(MapRefusedError);
    expect(said instanceof Error ? said.message : said).toBe('Brakuje części plików mapy.');
  });

  it('seats only the map that is still the room`s once the content is in', async () => {
    let loaded: (ir: typeof CONTENT) => void = () => undefined;
    const pending = new Promise<typeof CONTENT>((resolve) => {
      loaded = resolve;
    });
    const h = harness(undefined, () => pending);
    h.assets.observe(room());
    const seated = (seat: number) =>
      verifyMapDocuments(
        'forest',
        FOREST,
        scriptDocument('forest', { seats: [{ seat, control: 'human', tribe: 'viking', color: 'blue' }] }),
      );
    h.deliver(seated(3));
    h.deliver(seated(5));
    expect(h.assets.mapSlots()).toBeNull();
    loaded(CONTENT);
    await settle();
    // The first map's seats never show: the second replaced it while the content loaded.
    expect(h.assets.mapSlots()?.map((slot) => slot.player)).toEqual([5]);
    expect(h.changed).toHaveBeenCalledOnce();
  });

  it('seats nothing and reports nothing for a map delivered before the room was left', async () => {
    let loaded: (ir: typeof CONTENT) => void = () => undefined;
    const h = harness(
      undefined,
      () =>
        new Promise<typeof CONTENT>((resolve) => {
          loaded = resolve;
        }),
    );
    h.assets.observe(room());
    h.deliver(verifyMapDocuments('forest', FOREST, scriptDocument('forest')));
    h.assets.dispose();
    loaded(CONTENT);
    await settle();
    expect(h.assets.mapSlots()).toBeNull();
    expect(h.changed).not.toHaveBeenCalled();
    expect(h.failed).not.toHaveBeenCalled();
  });

  it('reports a map whose content does not load, or whose script the content cannot read', async () => {
    const offline = harness(undefined, async () => {
      throw new Error('offline');
    });
    offline.assets.observe(room());
    offline.deliver(verifyMapDocuments('forest', FOREST, scriptDocument('forest')));
    await settle();
    expect(offline.failed).toHaveBeenCalledWith(expect.objectContaining({ message: 'offline' }));
    expect(offline.assets.mapSlots()).toBeNull();

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const h = harness();
    h.assets.observe(room());
    const goths = scriptDocument('forest', {
      seats: [{ seat: 0, control: 'human', tribe: 'goths', color: 'blue' }],
    });
    h.deliver(verifyMapDocuments('forest', FOREST, goths));
    await settle();
    expect(h.failed).toHaveBeenCalledWith(expect.any(MapScriptUnreadable));
    vi.restoreAllMocks();
  });

  it('asks for the initial save once per room, whatever the relay answers, until Retry', async () => {
    const h = harness();
    const requests = () =>
      h.sent.filter((message) => (message as { kind: string }).kind === 'requestInitialSave');
    const joined = {
      ...room(),
      creator: 'Bartek',
      members: [
        {
          nick: 'Bartek',
          seat: 0,
          connected: true,
          compatibility: null,
          load: null,
          loading: null,
          roundTripMs: null,
          delayTicks: null,
          behindTicks: 0,
        },
      ],
    };
    h.assets.observe(joined);
    expect(requests()).toHaveLength(1);
    h.assets.observeMessage({
      kind: 'rejected',
      of: 'requestInitialSave',
      reason: { code: 'initialSaveMissing' },
    });
    h.assets.observe({
      ...joined,
      seats: [
        {
          player: 0,
          mode: 'human',
          claimable: true,
          offers: ['idle', 'computer', 'absent'],
          color: 1,
          nick: 'Bartek',
          ready: false,
        },
      ],
    });
    h.assets.observe(joined);
    expect(requests()).toHaveLength(1);
    h.assets.retry();
    expect(requests()).toHaveLength(2);
  });

  it('verifies the pinned cached save after its original uploader leaves the room', async () => {
    const verify = vi.fn(async () => SAVE);
    const h = harness(verify);
    h.assets.observe({ ...room(), creator: 'New host' });
    h.deliver(MAP);
    h.assets.observeMessage(BLOB);
    await settle();
    expect(verify).toHaveBeenCalledWith(BLOB.bytes, IDENTITY, MAP.mapId);
    expect(h.assets.initialSave()?.identity).toEqual(IDENTITY);
  });

  it('validates duplicate initial-save deliveries only once and publishes the verified identity', async () => {
    const verification = deferredSave();
    const verify = vi.fn(() => verification.promise);
    const h = harness(verify);
    h.assets.observe(room());
    h.deliver(MAP);
    h.assets.observeMessage(BLOB);
    h.assets.observeMessage(BLOB);
    await settle();
    expect(verify).toHaveBeenCalledTimes(1);
    verification.resolve(SAVE);
    await settle();
    expect(h.validate).toHaveBeenCalledTimes(1);
    expect(h.assets.initialSave()?.identity).toEqual(IDENTITY);
    expect(h.sent.at(-1)).toEqual({
      kind: 'setCompatibility',
      compatibility: { ...REPORT, save: IDENTITY.fingerprint },
    });
  });

  it('drops stale save verification errors after leave or disposal', async () => {
    for (const dispose of [false, true]) {
      const verification = deferredSave();
      const h = harness(vi.fn(() => verification.promise));
      h.assets.observe(room());
      h.deliver(MAP);
      // A delivered map is taken once the check against the content has read it.
      await settle();
      h.assets.observeMessage(BLOB);
      if (dispose) h.assets.dispose();
      else h.assets.observe(null);
      verification.reject(new Error('old room failure'));
      await settle();
      expect(h.failed).not.toHaveBeenCalled();
      expect(h.validate).not.toHaveBeenCalled();
      expect(h.assets.initialSave()).toBeNull();
    }
  });

  it('invalidates verification on retry before starting the replacement attempt', async () => {
    const first = deferredSave();
    const verify = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(SAVE);
    const h = harness(verify);
    h.assets.observe(room());
    h.deliver(MAP);
    // A delivered map is taken once the check against the content has read it.
    await settle();
    h.assets.observeMessage(BLOB);
    h.assets.retry();
    h.deliver(MAP);
    await settle();
    first.reject(new Error('superseded'));
    await settle();
    expect(verify).toHaveBeenCalledTimes(2);
    expect(h.failed).not.toHaveBeenCalled();
    expect(h.validate).toHaveBeenCalledTimes(1);
    expect(h.assets.initialSave()?.identity).toEqual(IDENTITY);
  });

  it('exposes saved roster metadata only after verification and validation, then repaints', async () => {
    const descriptor = {
      world: { kind: 'map' as const, mapId: MAP.mapId },
      seed: 1,
      speed: 1,
      rules: NO_RULE_OVERRIDES,
      seats: [{ player: 0, color: 0, mode: 'human' as const }],
      localSeat: 0,
    };
    const metadata = createSavedSessionMetadata(descriptor, [{ player: 0, nick: 'Ania' }]);
    const save = { ...SAVE, header: { ...SAVE.header, session: metadata } };
    const verification = deferredSave();
    const h = harness(vi.fn(() => verification.promise));
    let finish: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    h.validate.mockImplementation(async () => {
      await pending;
      return {
        ...NO_RULE_OVERRIDES,
        fog: 0 as const,
        progression: true,
        needs: true,
        alliedVision: false,
        papers: true,
      };
    });
    h.assets.observe(room());
    h.deliver(MAP);
    h.assets.observeMessage(BLOB);
    expect(h.assets.savedRoster()).toBeNull();
    verification.resolve(save);
    await settle();
    expect(h.assets.savedRoster()).toBeNull();
    expect(h.changed).not.toHaveBeenCalled();
    finish();
    await settle();
    expect(h.assets.savedRoster()).toEqual(metadata);
    expect(h.changed).toHaveBeenCalledOnce();
    h.assets.retry();
    expect(h.assets.savedRoster()).toBeNull();
    expect(h.changed).toHaveBeenCalledTimes(2);
  });

  it('does not expose roster hints when save validation fails', async () => {
    const h = harness();
    h.validate.mockRejectedValue(new Error('invalid saved world'));
    h.assets.observe(room());
    h.deliver(MAP);
    h.assets.observeMessage(BLOB);
    await settle();
    expect(h.assets.savedRoster()).toBeNull();
    expect(h.assets.initialSave()).toBeNull();
    expect(h.changed).not.toHaveBeenCalled();
  });

  it('passes prepared and missing map handles directly instead of refetching documents', async () => {
    const h = harness();
    h.assets.prepare(null, MAP);
    expect(h.transfer.prepare).toHaveBeenCalledWith(MAP);
    h.assets.observe(room());
    h.deliver(null);
    await settle();
    expect(h.load).toHaveBeenCalledWith(MAP.mapId, null);
    h.deliver(MAP);
    await settle();
    expect(h.load).toHaveBeenLastCalledWith(MAP.mapId, MAP);
  });
});
