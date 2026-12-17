import { existsSync } from 'node:fs';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { contentLobbyFingerprint } from '@open-northland/content/lobby-identity';
import { mapLobbySlots } from '@open-northland/data';
import {
  applyInitialSaveSeats,
  type GameSession,
  LockstepDriver,
  LoopbackTransport,
  NO_RULE_OVERRIDES,
  type ReplayDriver,
} from '@open-northland/lockstep';
import type { RoomSeatSetup } from '@open-northland/net-protocol';
import { Relay } from '@open-northland/net-server';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import { exportSaveGame, playerCommand, type Simulation, serializeSaveGame } from '@open-northland/sim';
import {
  parseReplayDocument,
  replayDocumentTextOf,
  replaySessionOf,
} from '@open-northland/world/session/save-files/replay';
import {
  buildMapWorkerWorld,
  buildRelayedMapWorld,
  type MapWorkerBoot,
} from '@open-northland/world/session/worker/map-world-boot';
import type { WorkerSessionOptions } from '@open-northland/world/session/worker/protocol';
import type { ReplaySource } from '@open-northland/world/session/worker/serve';
import { describe, expect, it } from 'vitest';
import { HeadlessClient } from '../../../../net-server/test/support/headless-client.js';
import { assembleRoom, runUntil, type Stage } from '../../../../net-server/test/support/session-run.js';
import {
  seededRandom,
  VirtualClock,
  VirtualNetwork,
} from '../../../../net-server/test/support/virtual-network.js';
import { authoredVacantMode, vacantOffers } from '../../../src/entries/main-menu/lobby/roster-state.js';
import { hasRealIr, loadContentUnderTest, rawIrUnderTest, servedTerrain } from '../helpers.js';
import { realLoweredScript, realMapPath, realMapScript } from '../real-map-world.js';

/**
 * A relayed match's recording plays back through the single-player world builder: the relayed
 * builder stands the recording world up, the playback builder the watched one, and both must meet on
 * one state. Covered from the room's first tick and for a room resumed from a save, whose seat
 * changes are applied at adoption, outside the builder.
 */

const MAP_ID = 'magiczny_las';
const RUN_TICKS = 300;
const ORDER_EVERY_TICKS = 20;
const SAVE_AT_TICKS = 120;
/** The tick the second client's RNG is pushed off its stream on. */
const DIVERGE_AT_TICK = 150;
const RESUMED_TICKS = 120;
const LINK = { latencyMs: 40, jitterMs: 10 };
const LOBBY_SETTLE_MS = 800;
const TIMEOUT_MS = 300_000;
const PLAYBACK_TICK_GUARD = 10_000;
const PLAYBACK_OPTIONS: WorkerSessionOptions = {
  speed: 1,
  paused: false,
  fogSeat: null,
  diagnostics: false,
  pauseOnSubMission: false,
};

type BootOf = (session: GameSession, saveText: string | null, replayText: string | null) => MapWorkerBoot;

async function mapBoot(): Promise<BootOf> {
  const { merge } = await loadContentUnderTest();
  const map = servedTerrain(MAP_ID);
  const ir = rawIrUnderTest() as ContentIr;
  const lowered = realLoweredScript(MAP_ID);
  return (session, saveText, replayText) => ({
    map,
    ir,
    script: lowered?.script ?? null,
    entities: lowered?.entities ?? null,
    content: merge.content,
    session,
    missions: null,
    saveText,
    replayText,
  });
}

function seatsFromScript(): readonly RoomSeatSetup[] {
  const script = realMapScript(MAP_ID);
  if (script === null) throw new Error(`${MAP_ID} ships no script`);
  return mapLobbySlots(script).map((slot) => ({
    player: slot.player,
    mode: authoredVacantMode(slot),
    offers: vacantOffers(slot),
    claimable: slot.claimable && !slot.hidden,
    color: slot.colorId,
  }));
}

/** The recording a served session would capture of `sim` now, composed from the builder's footing. */
function recordingOf(boot: MapWorkerBoot, sim: Simulation, source: ReplaySource): string {
  if (boot.content === null) throw new Error('the real map loaded no content to stamp');
  return replayDocumentTextOf({
    savedAt: 1764240000000,
    startedAt: 1764239000000,
    irVersion: boot.content.manifest.version,
    identity: {
      clientBuild: CLIENT_BUILD,
      gameVersion: GAME_VERSION,
      contentFingerprint: contentLobbyFingerprint(boot.content),
    },
    mapFingerprint: sim.mapFingerprint ?? null,
    stateHash: sim.hashState(),
    descriptor: source.descriptor,
    fromTick: source.fromTick,
    untilTick: sim.tick,
    initialSaveText: source.initialSaveText,
    logText: sim.commands.logText(),
  });
}

/** Watch the recording as the map entry would: a spectator's session over the playback builder. */
function playBack(bootOf: BootOf, replayText: string): Simulation {
  const document = parseReplayDocument(replayText);
  const saveText = document.initialSave === null ? null : JSON.stringify(document.initialSave);
  const playback = buildMapWorkerWorld(
    bootOf(replaySessionOf(document.descriptor), saveText, replayText),
    PLAYBACK_OPTIONS,
  );
  const driver = playback.driver as ReplayDriver;
  for (let guard = 0; !driver.ended && guard < PLAYBACK_TICK_GUARD; guard++) driver.runTick();
  if (!driver.ended) throw new Error('the playback never reached its recording end');
  return playback.sim;
}

function orderOf(seat: number, value: number) {
  return playerCommand(seat, {
    kind: 'setAssistantCounter',
    player: seat,
    counter: 'extraMen',
    value,
    infinite: false,
  });
}

describe.runIf(hasRealIr() && existsSync(realMapPath(MAP_ID)))('a relayed match plays back', () => {
  /** Two people play a room to `RUN_TICKS` and each plays its own recording back. `diverge` pushes
   *  the second client off its state there, so it carries on from the first one's snapshot. */
  async function playRoomAndWatch(diverge: number | null): Promise<HeadlessClient[]> {
    const bootOf = await mapBoot();
    const clock = new VirtualClock();
    const relay = new Relay({ now: clock.now });
    const stage: Stage = { clock, relay, network: new VirtualNetwork(clock, relay, seededRandom(2)) };
    const footing = new Map<Simulation, { boot: MapWorkerBoot; source: ReplaySource }>();
    const clients = [0, 1].map((i) => {
      const client = new HeadlessClient({
        token: `client-${i}-token-0123456789`,
        nick: `Gracz ${i}`,
        buildWorld: async (session) => {
          const boot = bootOf(session, null, null);
          const built = buildRelayedMapWorld(boot, null, null);
          if (built.replaySource === undefined) throw new Error('the relayed build pinned no recording');
          footing.set(built.sim, { boot, source: built.replaySource });
          return built.sim;
        },
        restoreWorld: async (session, save) => {
          const boot = bootOf(session, null, null);
          const saveText = serializeSaveGame(save);
          const built = buildRelayedMapWorld(boot, save, saveText);
          if (built.replaySource === undefined) throw new Error('the relayed build pinned no recording');
          // A served session decodes the snapshot's bytes into this text when it captures.
          footing.set(built.sim, {
            boot,
            source: { ...built.replaySource, initialSaveText: saveText },
          });
          return built.sim;
        },
      });
      stage.network.link(client, LINK);
      return client;
    });
    const seats = seatsFromScript();
    const openSeats = seats.filter((seat) => seat.mode === 'idle').map((seat) => seat.player);
    await assembleRoom(stage, clients, {
      settings: {
        name: MAP_ID,
        world: { kind: 'map', mapId: MAP_ID },
        seed: 7,
        rules: NO_RULE_OVERRIDES,
        speed: 1,
      },
      seats,
      seatOf: (i) => openSeats[i] ?? -1,
      settleMs: LOBBY_SETTLE_MS,
    });
    // Each client's recording is taken on its own last tick, as its own capture would.
    const recordings = new Map<HeadlessClient, { text: string; hash: string; tick: number }>();
    await runUntil(stage, clients, RUN_TICKS, {
      onTick: (client, tick) => {
        const seat = client.session?.localSeat;
        if (typeof seat === 'number' && tick % ORDER_EVERY_TICKS === seat % ORDER_EVERY_TICKS) {
          client.submit(orderOf(seat, tick % ORDER_EVERY_TICKS));
        }
        const sim = client.sim;
        if (sim !== null && client === clients[1] && tick === diverge) {
          sim.rng.setState(sim.rng.getState() ^ 1);
        }
        const held = sim === null ? undefined : footing.get(sim);
        if (sim === null || held === undefined || tick !== RUN_TICKS) return;
        recordings.set(client, {
          text: recordingOf(held.boot, sim, held.source),
          hash: sim.hashState(),
          tick,
        });
      },
    });
    expect(recordings.size).toBe(clients.length);
    for (const client of clients) {
      const recording = recordings.get(client);
      if (recording === undefined) throw new Error(`${client.nick} took no recording`);
      const origins = new Set(parseReplayDocument(recording.text).log.map((entry) => entry.origin));
      expect(origins.has('player'), client.nick).toBe(true);
      const played = playBack(bootOf, recording.text);
      expect({ tick: played.tick, hash: played.hashState() }, client.nick).toEqual({
        tick: recording.tick,
        hash: recording.hash,
      });
    }
    return clients;
  }

  it('reproduces a room played over the relay by two people beside the AI seats', {
    timeout: TIMEOUT_MS,
  }, async () => {
    const clients = await playRoomAndWatch(null);
    for (const client of clients) expect(client.restoredFrom, client.nick).toEqual([]);
  });

  it('reproduces the rest of a room for a client that came back from a snapshot', {
    timeout: TIMEOUT_MS,
  }, async () => {
    const [, restored] = await playRoomAndWatch(DIVERGE_AT_TICK);
    expect(restored?.restoredFrom).toHaveLength(1);
  });

  it('reproduces a room resumed from a save whose seat changed hands', { timeout: TIMEOUT_MS }, async () => {
    const bootOf = await mapBoot();
    const seats = seatsFromScript();
    const open = seats.filter((seat) => seat.mode === 'idle').map((seat) => seat.player);
    const [played, handedOver] = open;
    if (played === undefined || handedOver === undefined) throw new Error('the map opens two seats');
    const seatModes = (computer: readonly number[]): GameSession['seats'] =>
      seats.map((seat) => ({
        player: seat.player,
        color: seat.color ?? seat.player,
        mode: computer.includes(seat.player)
          ? ('computer' as const)
          : seat.player === played || seat.player === handedOver
            ? ('human' as const)
            : seat.mode,
      }));
    const first: GameSession = {
      world: { kind: 'map', mapId: MAP_ID },
      seed: 7,
      rules: NO_RULE_OVERRIDES,
      speed: 1,
      localSeat: played,
      seats: seatModes([]),
    };
    const saved = buildRelayedMapWorld(bootOf(first, null, null), null, null).sim;
    saved.run(SAVE_AT_TICKS);
    const saveText = serializeSaveGame(exportSaveGame(saved, { mapId: MAP_ID }));

    // The room resumes the save with one person's seat handed to the computer.
    const resumed: GameSession = {
      ...first,
      seats: seatModes([handedOver]),
      initialSave: { fingerprint: 'a'.repeat(64), tick: saved.tick },
    };
    const boot = bootOf(resumed, saveText, null);
    const built = buildRelayedMapWorld(boot, null, null);
    if (built.replaySource === undefined) throw new Error('the relayed build pinned no recording');
    applyInitialSaveSeats(built.sim, resumed, built.initialSeatSetups);
    const driver = new LockstepDriver({ sim: built.sim, transport: new LoopbackTransport() });
    for (let i = 0; i < RESUMED_TICKS; i++) {
      if (i % ORDER_EVERY_TICKS === 0) driver.submit(orderOf(played, i / ORDER_EVERY_TICKS));
      driver.runTick();
    }
    const text = recordingOf(boot, built.sim, built.replaySource);
    const document = parseReplayDocument(text);
    expect(document.fromTick).toBe(saved.tick);
    expect(document.log.some((entry) => entry.command.kind === 'setAiControl')).toBe(true);
    const watched = playBack(bootOf, text);
    expect({ tick: watched.tick, hash: watched.hashState() }).toEqual({
      tick: built.sim.tick,
      hash: built.sim.hashState(),
    });
  });
});
