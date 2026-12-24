import { type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import {
  type PlayerWireEnvelope,
  RecordingWriter,
  type ServerMessage,
  type WireFrame,
} from '@open-northland/net-protocol';
import { Relay } from '@open-northland/net-server';
import { type CommandEnvelope, playerCommand, Simulation, type TerrainMap } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { TEST_COMPATIBILITY } from '../../../../net-server/test/support/compatibility.js';
import { HeadlessClient } from '../../../../net-server/test/support/headless-client.js';
import {
  assembleRoom,
  type RoomPlan,
  runUntil,
  type Stage,
} from '../../../../net-server/test/support/session-run.js';
import { buildTestWorld, restoreTestWorld } from '../../../../net-server/test/support/test-world.js';
import {
  seededRandom,
  VirtualClock,
  VirtualNetwork,
} from '../../../../net-server/test/support/virtual-network.js';
import { aiContent } from '../../../../sim/test/fixtures/ai-content.js';
import { placing } from '../../../../sim/test/fixtures/buildings.js';
import { readRecording } from '../../../src/session/recording/read.js';
import { runRecording } from '../../../src/session/recording/run.js';
import { recordingText } from '../../support/recording.js';

/**
 * A relay records only what the players sent and its own seat handovers. Played back on a freshly
 * built world, that must bring back the game the clients ran, the computer players' part included.
 */

const ANIA = 0;
const BARTEK = 1;
const AI_SEAT = 2;
const CEZARY = 3;
const SEED = 7;
const LINK = { latencyMs: 60, jitterMs: 20 };
const SETTLE_MS = 500;
const ORDER_EVERY_TICKS = 25;
const LEAVES_AT = 60;
const MIDWAY = 200;
const SURRENDERS_AT = 300;
const RUN_TICKS = 340;
const VIKING = 1;
const HEADQUARTERS = 1;
const CIVILIST = 6;
const SPEARMAN = 32;
const AI_MEN = 6;
const MAP_WIDTH = 128;
const MAP_HEIGHT = 64;
const GRASSLAND: TerrainMap = {
  resolution: 'half-cell',
  width: MAP_WIDTH,
  height: MAP_HEIGHT,
  typeIds: new Array<number>(MAP_WIDTH * MAP_HEIGHT).fill(0),
};

const seat = (player: number, mode: 'idle' | 'computer'): RoomPlan['seats'][number] => ({
  player,
  mode,
  claimable: mode === 'idle',
  offers: mode === 'idle' ? ['idle', 'computer', 'absent'] : ['computer'],
  color: player,
});

/** Three people beside a computer player with an economy to run; Ania's and Bartek's duel decides it. */
function buildDuel(session: GameSession): Simulation {
  const sim = new Simulation({ seed: session.seed, content: aiContent(), map: GRASSLAND });
  const spawn = (owner: number, jobType: number, x: number, y: number): void =>
    sim.enqueueSetup({ kind: 'spawnSettler', jobType, tribe: VIKING, owner, x, y });
  sim.enqueueSetup({ kind: 'setAiControl', player: AI_SEAT, enabled: true });
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: AI_SEAT, tribes: [VIKING] });
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, HEADQUARTERS, VIKING),
    x: 30,
    y: 16,
    owner: AI_SEAT,
  });
  for (let man = 0; man < AI_MEN; man++) spawn(AI_SEAT, CIVILIST, 4 + 2 * man, 4);
  for (const owner of [ANIA, BARTEK, CEZARY]) spawn(owner, SPEARMAN, 4 + 2 * owner, 28);
  sim.enqueueSetup({
    kind: 'setMatchParticipants',
    players: [ANIA, BARTEK, AI_SEAT, CEZARY],
    victory: 'goals',
    goals: [{ kind: 'wonByMission' }, { kind: 'lostByMission' }],
    duel: [ANIA, BARTEK],
  });
  sim.step();
  return sim;
}

const counterOrder = (player: number, value: number): CommandEnvelope =>
  playerCommand(player, { kind: 'setAssistantCounter', player, counter: 'extraMen', value, infinite: false });

/** Writes the recording from what the relay sends one member, which is what it sends them all. */
function recorder() {
  const lines: string[] = [];
  let writer: RecordingWriter | null = null;
  const hear = (message: ServerMessage): void => {
    if (message.kind === 'start') {
      writer = new RecordingWriter((line) => lines.push(line), {
        match: null,
        startedAt: 1_764_240_000_000,
        session: message.session,
        players: [],
        identity: TEST_COMPATIBILITY,
      });
    } else if (message.kind === 'frame') writer?.frame(message);
    else if (message.kind === 'ended')
      writer?.finish({
        at: 1_764_240_100_000,
        tick: message.tick,
        hash: message.hash,
        outcome: null,
      });
  };
  return { hear, text: () => lines.join('') };
}

describe('a recording a relay wrote', () => {
  it('plays back to the state the clients shared, midway and at the end, computer players included', async () => {
    const clock = new VirtualClock();
    const relay = new Relay({ now: clock.now });
    const stage: Stage = { clock, relay, network: new VirtualNetwork(clock, relay, seededRandom(4)) };
    const recording = recorder();
    const clients = ['Ania', 'Bartek', 'Cezary'].map(
      (nick) =>
        new HeadlessClient({
          token: `${nick.toLowerCase()}-token-0123456789`,
          nick,
          buildWorld: async (session) => buildDuel(session),
          restoreWorld: restoreTestWorld,
          now: clock.now,
        }),
    );
    const [ania, bartek, cezary] = clients;
    if (ania === undefined || bartek === undefined || cezary === undefined) throw new Error('three clients');
    stage.network.link(
      {
        receive: (raw) => {
          recording.hear(raw as ServerMessage);
          ania.receive(raw);
        },
        attach: (send) => ania.attach(send),
      },
      LINK,
    );
    for (const client of [bartek, cezary]) stage.network.link(client, LINK);
    await assembleRoom(stage, clients, {
      settings: {
        name: 'duel',
        world: { kind: 'scene', sceneId: 'duel' },
        seed: SEED,
        rules: NO_RULE_OVERRIDES,
        speed: 1,
        kickedSeatMode: 'computer',
      },
      seats: [seat(ANIA, 'idle'), seat(BARTEK, 'idle'), seat(AI_SEAT, 'computer'), seat(CEZARY, 'idle')],
      seatOf: (i) => [ANIA, BARTEK, CEZARY][i] ?? null,
      settleMs: SETTLE_MS,
    });

    let midway = '';
    const played = await runUntil(stage, [ania, bartek], RUN_TICKS, {
      onTick: (client, tick) => {
        const mine = client.session?.localSeat;
        if (typeof mine === 'number' && tick % ORDER_EVERY_TICKS === mine)
          client.submit(counterOrder(mine, tick));
        if (client === ania && tick === LEAVES_AT) cezary.leaveRoom();
        if (client === ania && tick === MIDWAY) midway = ania.sim?.hashState() ?? '';
        if (client === bartek && tick === SURRENDERS_AT)
          client.submit(playerCommand(BARTEK, { kind: 'surrender', player: BARTEK }));
      },
    });
    expect(played.get(ania)?.hash).toBe(played.get(bartek)?.hash);

    const file = readRecording(recording.text());
    const sent = file.entries.flatMap((entry) => (entry.kind === 'frame' ? entry.commands : []));
    expect(sent.some(({ envelope }) => envelope.origin === 'admin')).toBe(true);
    // The clients' worlds ran the computer players' own orders, which no frame carried.
    expect(ania.sim?.commands.log.some(({ origin }) => origin === 'ai')).toBe(true);
    expect(sent.every(({ envelope }) => ['player', 'admin'].includes(envelope.origin))).toBe(true);

    let replayedMidway = '';
    const run = await runRecording(file, buildDuel, {
      onTick: (sim) => {
        if (sim.tick === MIDWAY) replayedMidway = sim.hashState();
      },
    });
    expect(replayedMidway).toBe(midway);
    expect(file.footer?.tick).toBeGreaterThan(SURRENDERS_AT);
    expect(run).toEqual({
      tick: file.footer?.tick,
      hash: file.footer?.hash,
      ending: { tick: file.footer?.tick, winner: ANIA, cause: 'defeat' },
      problem: null,
      refused: [],
    });
  });

  const WRONG_END = { at: 1, tick: 3, hash: '00000000', outcome: null };

  it('leaves out an envelope the sim refuses, and that one alone, as every client did', async () => {
    const unknown = { v: 2, origin: 'player', player: BARTEK, command: { kind: 'noSuchCommand' } } as const;
    const frame: WireFrame = {
      tick: 2,
      commands: [
        { envelope: unknown, sequence: 0 },
        { envelope: counterOrder(ANIA, 4) as PlayerWireEnvelope, sequence: 1 },
      ],
    };
    const counted: number[] = [];
    const run = await runRecording(readRecording(recordingText([frame], WRONG_END)), buildTestWorld, {
      onTick: (sim) => counted.push(sim.assistantCounters(ANIA).extraMen.value),
    });
    expect(counted).toEqual([0, 4, 4]);
    expect(run.refused).toMatchObject([{ tick: 2, seat: BARTEK }]);
    // A refused command must not cover the wrong end a recording claims.
    expect(run.problem).toEqual({ kind: 'hashMismatch', tick: 3, expected: WRONG_END.hash });
  });

  it('names the tick its world broke on, and no state for it', async () => {
    const run = await runRecording(readRecording(recordingText([], WRONG_END)), async (session) => {
      const sim = await buildTestWorld(session);
      const step = sim.step.bind(sim);
      sim.step = () => {
        if (sim.tick === 1) throw new Error('broken world');
        step();
      };
      return sim;
    });
    expect(run).toMatchObject({
      tick: 1,
      hash: null,
      problem: { kind: 'failed', tick: 2, reason: 'broken world' },
    });
  });
});
