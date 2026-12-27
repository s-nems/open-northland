import type { SyncDomain } from '@open-northland/sim';
import { MAX_BLOB_BYTES, MAX_COMMAND_DEPTH, MAX_COMMAND_KIND_LENGTH } from '../limits.js';
import type {
  BlobType,
  PlayerWireEnvelope,
  RelayWireEnvelope,
  WireCommand,
  WireDigest,
  WireEnvelope,
} from '../messages.js';
import { asArray, asCount, asInteger, asRecord, asString, keysOf, preview } from '../untrusted.js';
import { parseSeatIndex } from './seats.js';

export const BLOB_TYPES = keysOf<BlobType>({ snapshot: true, save: true, map: true, initialSave: true });

/** The sim's domains, repeated here so the relay never loads the sim; a test pins the copy. */
export const SYNC_DOMAINS = keysOf<SyncDomain>({
  rng: true,
  entities: true,
  players: true,
  movement: true,
  settlers: true,
  economy: true,
  combat: true,
  fog: true,
});

const WORD32_MAX = 0xffffffff;
const BASE64_SHAPE = /^[A-Za-z0-9+/]*={0,2}$/;
const BASE64_GROUP = 4;
const BYTES_PER_BASE64_GROUP = 3;
const MAX_BLOB_TEXT_LENGTH = Math.ceil(MAX_BLOB_BYTES / BYTES_PER_BASE64_GROUP) * BASE64_GROUP;

/** Whether `value` holds more than `levels` lists and objects one inside another. */
function deeperThan(levels: number, value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  if (levels === 0) return true;
  for (const inner of Object.values(value)) if (deeperThan(levels - 1, inner)) return true;
  return false;
}

/** The wire's own reading of a seat envelope: the authority half and how deep the command nests, since its
 *  payload is the sim's contract and the relay never applies one. */
export function parseWireEnvelope(value: unknown, at: string): PlayerWireEnvelope {
  const raw = asRecord(value, at);
  if (raw.origin !== 'player') {
    throw new Error(`${at}: the wire carries player envelopes only, got origin ${preview(raw.origin)}`);
  }
  const command = asRecord(raw.command, `${at}.command`);
  asString(command.kind, `${at}.command.kind`, MAX_COMMAND_KIND_LENGTH);
  if (deeperThan(MAX_COMMAND_DEPTH, command))
    throw new Error(`${at}.command: nested deeper than ${MAX_COMMAND_DEPTH}`);
  return {
    v: asCount(raw.v, `${at}.v`),
    origin: 'player',
    player: asInteger(raw.player, `${at}.player`),
    command: command as { readonly kind: string },
  };
}

/** An envelope inside a relay frame: a seat envelope, or the relay's one allowed trusted command. */
function parseFrameEnvelope(value: unknown, at: string): WireEnvelope {
  const raw = asRecord(value, at);
  if (raw.origin !== 'admin') return parseWireEnvelope(raw, at);
  const command = asRecord(raw.command, `${at}.command`);
  if (command.kind !== 'setAiControl') {
    throw new Error(`${at}: the relay may issue setAiControl only, got ${preview(command.kind)}`);
  }
  if (command.enabled !== true) throw new Error(`${at}.command.enabled: expected true`);
  if (command.computerEnabled !== true || command.mapAiEnabled !== true)
    throw new Error(`${at}.command: departure requires computer and map AI enabled`);
  const relayed: RelayWireEnvelope = {
    v: asCount(raw.v, `${at}.v`),
    origin: 'admin',
    command: {
      kind: 'setAiControl',
      player: parseSeatIndex(command.player, `${at}.command.player`),
      enabled: true,
      computerEnabled: true,
      mapAiEnabled: true,
    },
  };
  return relayed;
}

export function parseWireCommands(value: unknown, at: string): readonly WireCommand[] {
  return asArray(value, at).map((entry, i) => {
    const raw = asRecord(entry, `${at}[${i}]`);
    const sequence = asCount(raw.sequence, `${at}[${i}].sequence`);
    // The relay numbers a frame's commands 0..n-1 in order; anything else is not a relay frame.
    if (sequence !== i) throw new Error(`${at}[${i}]: sequence ${sequence} out of order`);
    return { envelope: parseFrameEnvelope(raw.envelope, `${at}[${i}].envelope`), sequence };
  });
}

/** Every domain, each an unsigned 32-bit word, and nothing else. */
export function parseDigest(value: unknown, at: string): WireDigest {
  const raw = asRecord(value, at);
  const digest: Partial<Record<SyncDomain, number>> = {};
  for (const domain of SYNC_DOMAINS) {
    const word = asCount(raw[domain], `${at}.${domain}`);
    if (word > WORD32_MAX) throw new Error(`${at}.${domain}: ${word} is not a 32-bit word`);
    digest[domain] = word;
  }
  const extra = Object.keys(raw).find((key) => !SYNC_DOMAINS.some((domain) => domain === key));
  if (extra !== undefined) throw new Error(`${at}: unknown domain ${preview(extra)}`);
  return digest as WireDigest;
}

/** Base64 text of at most `MAX_BLOB_BYTES` decoded; the relay never decodes it. */
export function parseBlobBytes(value: unknown, at: string): string {
  if (typeof value !== 'string') throw new Error(`${at}: expected base64 text`);
  // The length bound comes first: the shape check walks the whole text.
  if (value.length > MAX_BLOB_TEXT_LENGTH) throw new Error(`${at}: over ${MAX_BLOB_BYTES} bytes`);
  if (value.length === 0 || value.length % BASE64_GROUP !== 0 || !BASE64_SHAPE.test(value)) {
    throw new Error(`${at}: not base64`);
  }
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const bytes = (value.length / BASE64_GROUP) * BYTES_PER_BASE64_GROUP - padding;
  if (bytes > MAX_BLOB_BYTES) throw new Error(`${at}: ${bytes} bytes over ${MAX_BLOB_BYTES}`);
  return value;
}

export function parseStateHash(value: unknown, at: string): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}$/.test(value))
    throw new Error(`${at}: expected eight lowercase hexadecimal digits`);
  return value;
}
