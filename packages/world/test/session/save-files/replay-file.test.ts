import type { PlayerWireEnvelope } from '@open-northland/net-protocol';
import { type CommandEnvelope, playerCommand, Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import { RecordedOnOtherBuild } from '../../../src/session/recording/read.js';
import type { SaveBytes } from '../../../src/session/save-files/codec.js';
import { readReplayFile } from '../../../src/session/save-files/replay-file.js';
import { servedOverReplay } from '../../../src/session/worker/replay.js';
import { RECORDED_SESSION, RECORDING_START, recordingText } from '../../support/recording.js';

/** A relay's recording opens as the one replay document the game stores and plays. */

const BUILD = { irVersion: 7, clientBuild: 'test-build', gameVersion: '9.9.9-test' };
const END = 6;

const order = (value: number): CommandEnvelope =>
  playerCommand(0, { kind: 'setAssistantCounter', player: 0, counter: 'extraMen', value, infinite: false });
/** The orders by tick; the clock ran on past the end while the clients reported it. */
const ORDERS = [
  { tick: 2, envelope: order(3) },
  { tick: 5, envelope: order(1) },
  { tick: END + 1, envelope: order(9) },
];
const FRAMES = ORDERS.map(({ tick, envelope }) => ({
  tick,
  commands: [{ envelope: envelope as PlayerWireEnvelope, sequence: 0 }],
}));

/** A built world with a command of its own still to run, as a map's build leaves one. */
function builtSim(): Simulation {
  const sim = new Simulation({ seed: RECORDED_SESSION.seed, content: testContent() });
  sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  return sim;
}

/** The state the players stood at on {@link END}, each order applied by hand. */
function playedHash(): string {
  const sim = builtSim();
  for (const { tick, envelope } of ORDERS) sim.enqueueAt(envelope, tick, 0);
  sim.run(END);
  return sim.hashState();
}

const bytesOf = (text: string): SaveBytes => new TextEncoder().encode(text);

describe('opening a relay’s recording', () => {
  const hash = playedHash();
  const text = recordingText(FRAMES, { at: 1_764_240_000_000, tick: END, hash, outcome: null }, (writer) => {
    writer.chat({ from: 'Ania', flag: 'PL', text: 'glhf', at: 1_764_239_000_500, tick: null });
    writer.pause({ paused: true, by: 'Bartek', at: 1_764_239_001_000, tick: 1 });
    writer.chat({ from: 'Bartek', text: 'moment', at: 1_764_239_001_500, tick: 1 });
  });

  it('gives the replay of its players, chat and frames, which plays to the state the room agreed on', async () => {
    const { document } = await readReplayFile(bytesOf(text), BUILD);
    expect(document).toMatchObject({
      irVersion: BUILD.irVersion,
      identity: { clientBuild: 'test-build', gameVersion: '9.9.9-test', contentFingerprint: null },
      mapFingerprint: null,
      roomMapFingerprint: RECORDING_START.identity.map,
      roomContentFingerprint: RECORDING_START.identity.content,
      descriptor: { ...RECORDED_SESSION, localSeat: 'observer' },
      stateHash: hash,
      startedAt: RECORDING_START.startedAt,
      untilTick: END,
    });
    expect(document.players).toEqual([
      { seat: 0, nick: 'Ania', flag: 'PL' },
      { seat: 1, nick: 'Bartek' },
    ]);
    expect(document.chat.map(({ from, tick }) => [from, tick])).toEqual([
      ['Ania', null],
      ['Bartek', 1],
    ]);

    const sim = builtSim();
    const { driver } = servedOverReplay({ sim, extras: null }, { speed: 1, paused: false }, document);
    while (sim.tick < END) driver.advance(1000);
    expect(sim.hashState()).toBe(hash);
    expect(sim.commands.log.map(({ origin }) => origin)).toEqual(['setup', 'player', 'player']);
  });

  it('refuses the recording of another build, whose log this one may read wrongly', async () => {
    const other = readReplayFile(bytesOf(text), { ...BUILD, clientBuild: 'other-build' });
    await expect(other).rejects.toThrow(RecordedOnOtherBuild);
    await expect(other).rejects.toMatchObject({ version: '9.9.9-test' });
  });

  it('names the version of one written in a layout this build does not know', async () => {
    const [header = '', ...lines] = text.split('\n');
    const older = [JSON.stringify({ ...JSON.parse(header), version: 1, session: {} }), ...lines].join('\n');
    const other = readReplayFile(bytesOf(older), { ...BUILD, gameVersion: '10.0.0' });
    await expect(other).rejects.toMatchObject({ version: '9.9.9-test' });
    await expect(readReplayFile(bytesOf(older), BUILD)).rejects.not.toBeInstanceOf(RecordedOnOtherBuild);
  });
});
