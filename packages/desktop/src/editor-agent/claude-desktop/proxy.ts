import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import type { AgentListing } from '../listing.js';
import { readProxySettings } from '../settings.js';
import { createRelay, type Post, postToShell, type Reach, type ShellAddress } from './relay.js';

/** Names the shell profile whose `editor-agent.json` gives the port, in place of the installed game's
 *  (a test or a `--user-data-dir` run). */
export const EDITOR_AGENT_PROFILE_ENV = 'ON_EDITOR_AGENT_PROFILE';

export interface ProxySetup {
  /** The client's messages, one JSON-RPC message per line. */
  readonly input: Readable;
  /** Takes nothing but answers, one per line. */
  readonly output: Writable;
  /** A diagnostic line; never a message, its arguments or an answer. */
  readonly log: (line: string) => void;
  readonly listing: AgentListing;
  readonly version: string;
  /** The profile's `editor-agent.json`, read for every message, so a port the shell moved to or a game
   *  started later is found without a restart. */
  readonly settingsPath: string;
  readonly post?: Post;
}

type Json = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The key of a request's id, and of the request a cancellation names; null for anything else. */
function requestKey(value: unknown): string | null {
  return typeof value === 'string' || typeof value === 'number' ? JSON.stringify(value) : null;
}

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

/** What the log says once the game's reach changes; a line that is no JSON is said each time. */
function describeReach(reach: Reach): string {
  switch (reach.kind) {
    case 'answered':
      return 'the game answers; messages go to it';
    case 'notJson':
      return 'a line was no JSON; answered with a parse error';
    case 'unreachable':
      return describeUnreachable(reach.address);
  }
}

function describeUnreachable(address: ShellAddress): string {
  switch (address.kind) {
    case 'off':
      return "the game's AI connection is off; answering from the tool listing";
    case 'otherVersion':
      return "the game's settings file is of another version than this extension; answering from the tool listing and asking for the extension to be saved again";
    case 'port':
      return `nothing answers at port ${address.port} (the game or its map editor is closed); answering from the tool listing`;
  }
}

/**
 * Serves the MCP stdio transport on `input` and `output` until the input ends: each line is relayed to
 * the shell's server and its answer written as one line; a notification writes nothing, nor does a
 * request the client cancelled. Ends once every answer under way is written or dropped.
 */
export async function runProxy(setup: ProxySetup): Promise<void> {
  const { output, log, settingsPath } = setup;
  const relay = createRelay({
    listing: setup.listing,
    version: setup.version,
    post: setup.post ?? postToShell,
  });
  const running = new Map<string, AbortController>();
  const pending = new Set<Promise<void>>();
  let lastReach: string | null = null;
  // A client that went away leaves nothing to write to; that is no error of the proxy's.
  output.on('error', () => undefined);

  const addressNow = (): ShellAddress => {
    const read = readProxySettings(settingsPath);
    if (read.kind === 'otherVersion') return read;
    return read.settings.enabled ? { kind: 'port', port: read.settings.port } : { kind: 'off' };
  };

  const handle = async (line: string): Promise<void> => {
    const message = parsed(line);
    const isRequest = isObject(message) && typeof message.method === 'string' && 'id' in message;
    const key = isRequest ? requestKey(message.id) : null;
    if (isObject(message) && message.method === 'notifications/cancelled' && isObject(message.params)) {
      const named = requestKey(message.params.requestId);
      if (named !== null) running.get(named)?.abort();
    }
    const cancel = new AbortController();
    if (key !== null) running.set(key, cancel);
    try {
      const { body, reach } = await relay.relay(line, addressNow(), cancel.signal);
      if (cancel.signal.aborted) return;
      const described = describeReach(reach);
      if (reach.kind === 'notJson') log(described);
      else if (described !== lastReach) {
        log(described);
        lastReach = described;
      }
      if (body !== null) output.write(`${JSON.stringify(body)}\n`);
    } finally {
      if (key !== null && running.get(key) === cancel) running.delete(key);
    }
  };

  const lines = createInterface({ input: setup.input, crlfDelay: Number.POSITIVE_INFINITY });
  for await (const line of lines) {
    if (line.trim() === '') continue;
    const step = handle(line.trim()).catch((error: unknown) =>
      log(`a message failed: ${error instanceof Error ? error.name : 'unknown error'}`),
    );
    pending.add(step);
    void step.finally(() => pending.delete(step));
  }
  // A closed input is the client's shutdown: calls under way are dropped, not waited for.
  for (const cancel of running.values()) cancel.abort();
  await Promise.all(pending);
}
