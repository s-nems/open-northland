import { STANDARD_CUSTOM_RULES } from '@open-northland/lockstep';
import { adminCommand, exportSaveGame, Simulation, serializeSaveGame } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import {
  parseReplayDocument,
  REPLAY_FORMAT_VERSION,
  REPLAY_KIND,
  type ReplayDocument,
  type ReplayRoom,
  replayDocumentTextOf,
  replaySessionOf,
} from '../../../src/session/save-files/replay.js';

/**
 * A replay document round-trips through the text its capture assembles, and a reader refuses any
 * other kind, version or malformed entry before the boot spends its time standing a world up.
 */

const MAP_ID = 'magical-forest';

function descriptorOf(mapId: string) {
  return {
    world: { kind: 'map' as const, mapId },
    seed: 5,
    seats: [{ player: 0, mode: 'human' as const, color: 0 }],
    localSeat: 0,
    rules: {
      fog: null,
      progression: null,
      needs: null,
      weather: null,
      dayNight: null,
      alliedVision: null,
      peace: null,
      storageCapacity: null,
      basicYield: null,
      oreYield: null,
      papers: null,
      ...STANDARD_CUSTOM_RULES,
    },
    speed: 1,
  };
}

function documentTextOf(parts: {
  readonly untilTick: number;
  readonly players?: ReplayRoom['players'];
  readonly chat?: ReplayRoom['chat'];
  readonly initialSaveText?: string | null;
  readonly logText?: string;
}): string {
  return replayDocumentTextOf({
    savedAt: 1764240000000,
    startedAt: 1764239000000,
    irVersion: 7,
    identity: { clientBuild: 'test-build', gameVersion: '9.9.9-test', contentFingerprint: 'content-x' },
    mapFingerprint: null,
    roomMapFingerprint: null,
    roomContentFingerprint: null,
    stateHash: 'abcd0123',
    descriptor: descriptorOf(MAP_ID),
    players: parts.players ?? [],
    chat: parts.chat ?? [],
    untilTick: parts.untilTick,
    initialSaveText: parts.initialSaveText ?? null,
    logKind: 'applied',
    logText: parts.logText ?? '[]',
  });
}

/** A two-tick session's recording: the world build's tick, then one logged command. */
function recordedText(): string {
  const sim = new Simulation({ seed: 5, content: testContent() });
  sim.step();
  sim.commands.discardPending();
  sim.enqueueAt(adminCommand({ kind: 'setNeedsEnabled', enabled: false }), sim.tick + 1, 0);
  sim.step();
  return replayDocumentTextOf({
    savedAt: 1764240000000,
    startedAt: 1764239000000,
    irVersion: 7,
    identity: { clientBuild: 'test-build', gameVersion: '9.9.9-test', contentFingerprint: 'content-x' },
    mapFingerprint: null,
    roomMapFingerprint: null,
    roomContentFingerprint: null,
    stateHash: 'abcd0123',
    descriptor: descriptorOf(MAP_ID),
    players: [],
    chat: [],
    untilTick: sim.tick,
    initialSaveText: null,
    logKind: 'applied',
    logText: sim.commands.logText(),
  });
}

describe('replay document', () => {
  it('round-trips the capture text through the parser', () => {
    const parsed = parseReplayDocument(recordedText());
    expect(parsed.kind).toBe(REPLAY_KIND);
    expect(parsed.version).toBe(REPLAY_FORMAT_VERSION);
    expect(parsed.irVersion).toBe(7);
    expect(parsed.identity).toEqual({
      clientBuild: 'test-build',
      gameVersion: '9.9.9-test',
      contentFingerprint: 'content-x',
    });
    expect(parsed.mapFingerprint).toBeNull();
    expect(parsed.stateHash).toBe('abcd0123');
    expect(parsed.untilTick).toBe(2);
    expect(parsed.initialSave).toBeNull();
    expect(parsed.descriptor.world).toEqual({ kind: 'map', mapId: MAP_ID });
    expect(parsed.log.map((entry) => [entry.applyTick, entry.sequence])).toEqual([[2, 0]]);
  });

  it('embeds a restored save verbatim and hands it back as text', () => {
    const sim = new Simulation({ seed: 3, content: testContent() });
    sim.step();
    const saveText = serializeSaveGame(exportSaveGame(sim));
    const parsed = parseReplayDocument(documentTextOf({ untilTick: 1, initialSaveText: saveText }));
    expect(parsed.initialSave).toEqual(JSON.parse(saveText));
  });

  it('keeps who played a relayed game and what was said in its room, and refuses either malformed', () => {
    const players = [{ seat: 0, nick: 'Ania', flag: 'PL' }];
    const chat = [
      { from: 'Ania', flag: 'PL', text: 'glhf', at: 1764239000000, tick: null },
      { from: 'Bartek', text: 'gg', at: 1764239100000, tick: 4 },
    ];
    const text = documentTextOf({ untilTick: 5, players, chat });
    expect(parseReplayDocument(text)).toMatchObject({ players, chat });
    expect(() => parseReplayDocument(text.replace('glhf', 'gl\\nhf'))).toThrow(/printable/);
    expect(() => parseReplayDocument(text.replace('"seat":0', '"seat":99'))).toThrow(/seat 99/);
  });

  it('refuses another kind and version', () => {
    expect(() => parseReplayDocument('{"kind":"open-northland-save"}')).toThrow(/not a replay/);
    const other = recordedText().replace(
      `"version":${REPLAY_FORMAT_VERSION}`,
      `"version":${REPLAY_FORMAT_VERSION + 1}`,
    );
    expect(() => parseReplayDocument(other)).toThrow(/unsupported replay format version/);
  });

  it('refuses times no date can show', () => {
    const beyond = Number.MAX_SAFE_INTEGER;
    for (const [field, time] of [
      ['savedAt', -beyond],
      ['savedAt', beyond],
      ['startedAt', beyond],
    ] as const) {
      const text = recordedText().replace(new RegExp(`"${field}":\\d+`), `"${field}":${time}`);
      expect(() => parseReplayDocument(text), `${field} ${time}`).toThrow(field);
    }
  });

  it('refuses a log whose entries are not commands the sim knows, or run out of order', () => {
    const entry = (applyTick: number, kind: string): string =>
      `{"v":2,"origin":"admin","command":{"kind":"${kind}","enabled":true},"applyTick":${applyTick},"sequence":0}`;
    const withLog = (logText: string): string => documentTextOf({ untilTick: 5, logText });
    expect(() => parseReplayDocument(withLog(`[${entry(2, 'setNeedsEnabled')}]`))).not.toThrow();
    expect(() => parseReplayDocument(withLog(`[${entry(2, 'noSuchCommand')}]`))).toThrow(/command/);
    expect(() =>
      parseReplayDocument(withLog(`[${entry(3, 'setNeedsEnabled')},${entry(2, 'setNeedsEnabled')}]`)),
    ).toThrow(/does not follow/);
    expect(() => parseReplayDocument(withLog(`[${entry(-3, 'setNeedsEnabled')}]`))).toThrow(/applyTick/);
  });

  it('plays a recorded session back as a spectator seat', () => {
    const parsed: ReplayDocument = parseReplayDocument(recordedText());
    const session = replaySessionOf(parsed.descriptor);
    expect(session.localSeat).toBe('observer');
    expect(session.world).toEqual({ kind: 'map', mapId: MAP_ID });
  });
});
