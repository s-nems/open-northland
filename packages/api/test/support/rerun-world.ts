import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { loadLobbyCompatibility } from '@open-northland/content/lobby-identity';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { mergeRealContent } from '@open-northland/content/real-content';
import {
  lowerVerifiedMapScript,
  readVerifiedMapDocuments,
  verifyMapDocuments,
} from '@open-northland/content/transfer/documents';
import { parseGeneratedContentSet } from '@open-northland/data';
import {
  type GameSession,
  LockstepDriver,
  NO_RULE_OVERRIDES,
  type TickFrame,
} from '@open-northland/lockstep';
import { decodeTerrain } from '@open-northland/map-format';
import { type PlayerWireEnvelope, RecordingWriter, type WireDigest } from '@open-northland/net-protocol';
import { playerCommand, type SaveGame, type Simulation, saveFingerprint } from '@open-northland/sim';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';
import { scriptDocument } from '../../../content/test/support/catalog-maps.js';
import { authoredTerrainDocument } from '../../../content/test/support/world-maps.js';
import { aiContent } from '../../../sim/test/fixtures/ai-content.js';

/** A game small enough to run in a moment: two seats, a civilian each, on a meadow of 6 by 6 cells. */
export const ISLAND = 'island';
export const TREE = 'a'.repeat(64);
export const NEXT_TREE = 'b'.repeat(64);
const COLORS = [0, 4];
const FOUND_ELSEWHERE = 302;
const NOT_FOUND = 404;
const BROKEN = 500;

/** The generated content of the game, by path. */
export type ContentFiles = Record<string, unknown>;

export function islandFiles(): ContentFiles {
  const seat = { control: 'human', tribe: 'viking' } as const;
  const person = { kind: 'person', hy: 5, profession: 'civilian' } as const;
  return {
    '/ir.json': aiContent(),
    [`/maps/${ISLAND}.terrain.json`]: authoredTerrainDocument(),
    [`/maps/${ISLAND}.script.json`]: scriptDocument(ISLAND, {
      seats: [
        { ...seat, seat: 0, color: 'yellow' },
        { ...seat, seat: 1, color: 'cyan' },
      ],
      units: [
        { ...person, id: 'u1', hx: 3, seat: 0 },
        { ...person, id: 'u2', hx: 8, seat: 1 },
      ],
    }),
  };
}

/** The game's web host. */
export interface ContentHost {
  readonly url: string;
  files: ContentFiles;
  /** The tree it serves now; null for a development server. */
  tree: string | null;
  /** Answers everything with an error. */
  broken: boolean;
  /** The paths asked for so far. */
  readonly asked: string[];
  close(): Promise<void>;
}

export async function startContentHost(files: ContentFiles = islandFiles()): Promise<ContentHost> {
  const server = createServer(({ url = '' }, response) => {
    host.asked.push(url);
    const [, tree, path = url] = /^\/c\/([0-9a-f]{64})(\/.*)$/.exec(url) ?? [];
    if (host.broken) response.writeHead(BROKEN).end();
    else if (url === '/version.json') {
      response.end(host.tree === null ? '<!doctype html>' : JSON.stringify({ content: host.tree }));
    } else if (tree !== undefined && tree !== host.tree) {
      // As the web image does for a page older than its content.
      response.writeHead(FOUND_ELSEWHERE, { location: path }).end();
    } else if (Object.hasOwn(host.files, path)) response.end(JSON.stringify(host.files[path]));
    else response.writeHead(NOT_FOUND).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const host: ContentHost = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    files,
    tree: TREE,
    broken: false,
    asked: [],
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
  return host;
}

export interface IslandMatch {
  readonly match: string;
  /** Of seat 0 and seat 1. */
  readonly accounts: readonly [string, string];
  /** The client build the players' games were. */
  readonly build: string;
  /** Seat 1 surrenders in the world on this tick; null leaves the match open. */
  readonly surrendersAt?: number | null;
  /** The tick a match nobody won stops on. */
  readonly stopsAt?: number;
  /** What the relay saw of a disagreement, given what a true game tells of each tick. */
  readonly evidence?: (truth: IslandTruth) => readonly Evidence[];
  /** The state the relay took from the players' reports; left out, it is the true one. */
  readonly reported?: string | null;
}

export type Evidence = Parameters<RecordingWriter['evidence']>[0];

export interface IslandTruth {
  /** Of the ticks played, by tick. */
  readonly digests: ReadonlyMap<number, WireDigest>;
  readonly hashes: ReadonlyMap<number, string>;
  readonly fingerprints: ReadonlyMap<number, string>;
}

export interface IslandRecording {
  readonly text: string;
  readonly tick: number;
  readonly hash: string;
}

/** The world a player's client builds from the session, or restores from `save`. */
export function islandWorld(
  session: GameSession,
  save: SaveGame | null,
  files: ContentFiles = islandFiles(),
): Simulation {
  const ir = JSON.parse(JSON.stringify(files['/ir.json'])) as ContentIr;
  const handle = verifyMapDocuments(
    ISLAND,
    files[`/maps/${ISLAND}.terrain.json`],
    files[`/maps/${ISLAND}.script.json`],
  );
  const lowered = lowerVerifiedMapScript(handle, ir);
  return buildMapWorldFromInputs({
    map: lowerMapTerrain(decodeTerrain(readVerifiedMapDocuments(handle).map), ir),
    ir,
    script: lowered?.script ?? null,
    entities: lowered?.entities ?? null,
    content: mergeRealContent(parseGeneratedContentSet(ir)).content,
    session,
    missions: null,
    save,
  }).sim;
}

const SURRENDERS_AT = 20;
const STOPS_AT = 30;

/** Plays the island as a player's client does and records it as the relay would. */
export async function recordIsland(
  {
    match,
    accounts,
    build,
    surrendersAt = SURRENDERS_AT,
    stopsAt = STOPS_AT,
    evidence = () => [],
    reported,
  }: IslandMatch,
  files: ContentFiles = islandFiles(),
): Promise<IslandRecording> {
  const session: GameSession = {
    world: { kind: 'map', mapId: ISLAND },
    seed: 5,
    seats: accounts.map((_, player) => ({ player, mode: 'human', color: COLORS[player] ?? player })),
    localSeat: 0,
    rules: NO_RULE_OVERRIDES,
    speed: 3,
    duel: true,
  };
  const serve = async (path: string): Promise<Response> =>
    Object.hasOwn(files, path)
      ? new Response(JSON.stringify(files[path]))
      : new Response(null, { status: NOT_FOUND });
  const { client, version, content, map } = await loadLobbyCompatibility(ISLAND, serve, build);

  const sim = islandWorld(session, null, files);
  const surrender = playerCommand(1, { kind: 'surrender', player: 1 });
  const frameOf = (tick: number): TickFrame => ({
    tick,
    commands: tick === surrendersAt ? [{ envelope: surrender, sequence: 0 }] : [],
  });
  const driver = new LockstepDriver({ sim, transport: { take: frameOf, submit: () => undefined } });
  // As a client in a room does.
  sim.setSyncDigest(true, { captureInputs: true });
  const digests = new Map<number, WireDigest>();
  const hashes = new Map<number, string>();
  const fingerprints = new Map<number, string>();
  while (!sim.matchEnded() && sim.tick < stopsAt) {
    driver.runTick();
    const digest = sim.syncDigest();
    if (digest !== null) digests.set(digest.tick, digest.domains);
    hashes.set(sim.tick, sim.hashState());
    fingerprints.set(sim.tick, saveFingerprint(sim));
  }

  const lines: string[] = [];
  const writer = new RecordingWriter((line) => lines.push(line), {
    match,
    startedAt: 1_764_239_000_000,
    session,
    players: accounts.map((account, seat) => ({ seat, nick: `Player${seat}`, account })),
    identity: { client, version, content, map },
  });
  writer.chat({ from: 'Player0', text: 'good luck', at: 1, tick: null });
  if (surrendersAt !== null) {
    const envelope = surrender as PlayerWireEnvelope;
    writer.frame({ tick: surrendersAt, commands: [{ envelope, sequence: 0 }] });
  }
  for (const seen of evidence({ digests, hashes, fingerprints })) writer.evidence(seen);
  const ended = { tick: sim.tick, hash: sim.hashState() };
  const hash = reported === undefined ? ended.hash : reported;
  writer.finish({ at: 1_764_241_000_000, tick: ended.tick, hash, outcome: null });
  return { text: lines.join(''), ...ended };
}
