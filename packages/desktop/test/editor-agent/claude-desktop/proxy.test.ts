import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ListedTool } from '@open-northland/editor-agent/tools';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RELAY_FAILED_TEXT, runProxy } from '../../../src/editor-agent/claude-desktop/proxy.js';
import {
  EXTENSION_OUTDATED,
  GAME_UNREACHABLE,
  postToShell,
  postToShellWithin,
} from '../../../src/editor-agent/claude-desktop/relay.js';
import { LOOPBACK_ADDRESS, listenMcp, type McpHttpServer } from '../../../src/editor-agent/http.js';
import type { AgentListing } from '../../../src/editor-agent/listing.js';
import {
  answerMcp,
  CLIENT_CAPABILITIES_META,
  INTERNAL_ERROR,
  type McpServer,
  PARSE_ERROR,
  PROTOCOL_VERSION_META,
  type ToolAnswer,
} from '../../../src/editor-agent/rpc.js';
import {
  EDITOR_AGENT_SETTINGS_FILE,
  EDITOR_AGENT_SETTINGS_VERSION,
} from '../../../src/editor-agent/settings.js';

const LEGACY = '2025-11-25';
const MODERN = '2026-07-28';
const GAME_VERSION = '9.8.7';
/** Long enough for a message to reach the server, or for an answer that should not come to arrive. */
const SETTLE_MS = 100;
/** How long a POST waits in the test of a server that never answers. */
const SHORT_POST_MS = 200;
const HTTP_INTERNAL_ERROR = 500;
const HTTP_PAYLOAD_TOO_LARGE = 413;

const tool = (name: string): ListedTool => ({
  name,
  description: `${name} does things.`,
  inputSchema: { type: 'object' },
  annotations: { readOnlyHint: true },
});
/** What the proxy answers from while nothing answers; the live server lists another tool. */
const LISTING: AgentListing = {
  name: 'northland-editor',
  instructions: 'Listed.',
  tools: [tool('listed_tool')],
};

type Json = Record<string, unknown>;

let profile: string;
let servers: McpHttpServer[];
let plainServers: Server[];
let input: PassThrough;
let output: PassThrough;
let written: Json[];
let logs: string[];
let running: Promise<void>;

beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), 'northland-proxy-'));
  servers = [];
  plainServers = [];
  input = new PassThrough();
  output = new PassThrough();
  written = [];
  logs = [];
  let buffered = '';
  output.on('data', (chunk: Buffer) => {
    buffered += chunk.toString('utf8');
    const lines = buffered.split('\n');
    buffered = lines.pop() ?? '';
    for (const line of lines) written.push(JSON.parse(line) as Json);
  });
});

afterEach(async () => {
  input.end();
  await running;
  for (const server of servers) await server.close();
  for (const server of plainServers) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await rm(profile, { recursive: true, force: true });
});

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, SETTLE_MS));

function start(post = postToShell): void {
  running = runProxy({
    input,
    output,
    log: (line) => logs.push(line),
    listing: LISTING,
    version: GAME_VERSION,
    settingsPath: join(profile, EDITOR_AGENT_SETTINGS_FILE),
    post,
  });
}

const remember = (port: number, enabled = true): Promise<void> =>
  writeFile(
    join(profile, EDITOR_AGENT_SETTINGS_FILE),
    JSON.stringify({ version: EDITOR_AGENT_SETTINGS_VERSION, enabled, port }),
  );

/** The shell's real server on a port the system picks, its tool calls answered by `call`. */
async function shell(
  call: McpServer['call'] = async (name) => ({ text: `ran ${name}`, isError: false }),
): Promise<McpHttpServer> {
  const server: McpServer = {
    name: 'northland-editor',
    version: 'live',
    instructions: 'Live.',
    tools: [tool('live_tool')],
    call,
  };
  const listening = await listenMcp((request) => answerMcp(server, request), [0]);
  servers.push(listening);
  return listening;
}

/** A server at a port the system picks that answers each POST with `status` and no JSON-RPC, or never
 *  answers without one. */
async function plainServer(status?: number): Promise<number> {
  const server = createServer((_request, response) => {
    if (status === undefined) return;
    response.writeHead(status, { 'content-type': 'text/plain' });
    response.end('not an MCP message');
  });
  plainServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK_ADDRESS, resolve));
  return (server.address() as AddressInfo).port;
}

const failure = (id: number, message: unknown): Json => ({
  jsonrpc: '2.0',
  id,
  error: { code: INTERNAL_ERROR, message },
});

/** Sends `messages` as lines and waits for `answers` lines more than were written before. */
async function exchange(messages: readonly (Json | string)[], answers: number): Promise<Json[]> {
  const before = written.length;
  for (const message of messages)
    input.write(`${typeof message === 'string' ? message : JSON.stringify(message)}\n`);
  await vi.waitFor(() => expect(written.length).toBeGreaterThanOrEqual(before + answers));
  return written.slice(before);
}

const initialize = (id: number): Json => ({
  jsonrpc: '2.0',
  id,
  method: 'initialize',
  params: { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: 'test', version: '1' } },
});
const request = (id: number, method: string, params: Json = {}): Json => ({
  jsonrpc: '2.0',
  id,
  method,
  params,
});
const callTool = (id: number, name: string): Json => request(id, 'tools/call', { name, arguments: {} });
const toolNames = (answer: Json | undefined): unknown =>
  (answer?.result as { tools?: { name: string }[] } | undefined)?.tools?.map(({ name }) => name);
const callResult = (answer: Json | undefined): unknown => answer?.result;

describe('runProxy', () => {
  it("relays initialize, tools/list and a tool call to the shell's server", async () => {
    const server = await shell();
    await remember(server.port);
    start();
    const [opened] = await exchange([initialize(1)], 1);
    expect(opened).toMatchObject({
      id: 1,
      result: { protocolVersion: LEGACY, serverInfo: { version: 'live' } },
    });
    // The two requests are relayed at once, so their answers arrive in either order.
    const answers = await exchange(
      [
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        request(2, 'tools/list'),
        callTool(3, 'read_script'),
      ],
      2,
    );
    const answerTo = (id: number): Json | undefined => answers.find((answer) => answer.id === id);
    expect(toolNames(answerTo(2))).toEqual(['live_tool']);
    expect(callResult(answerTo(3))).toEqual({
      content: [{ type: 'text', text: 'ran read_script' }],
      isError: false,
    });
  });

  it('mirrors a modern request into the headers the server checks against its body', async () => {
    const server = await shell();
    await remember(server.port);
    start();
    const meta = { [PROTOCOL_VERSION_META]: MODERN, [CLIENT_CAPABILITIES_META]: {} };
    const [answer] = await exchange(
      [request(1, 'tools/call', { name: 'find_spots', arguments: {}, _meta: meta })],
      1,
    );
    expect(answer).toMatchObject({ id: 1, result: { resultType: 'complete', isError: false } });
  });

  it('while nothing answers, lists the tools from the listing and tells the model how to bring the game up', async () => {
    const server = await shell();
    const port = server.port;
    await server.close();
    servers = [];
    await remember(port);
    start();
    const answers = await exchange([initialize(1), request(2, 'tools/list'), callTool(3, 'apply_edits')], 3);
    const byId = (id: number): Json | undefined => answers.find((answer) => answer.id === id);
    expect(byId(1)).toMatchObject({
      result: { protocolVersion: LEGACY, serverInfo: { version: GAME_VERSION } },
    });
    expect(toolNames(byId(2))).toEqual(['listed_tool']);
    expect(callResult(byId(3))).toEqual({
      content: [{ type: 'text', text: GAME_UNREACHABLE.text }],
      isError: true,
    });
    expect(logs).toEqual([
      `nothing answers at port ${port} (the game or its map editor is closed); answering from the tool listing`,
    ]);
  });

  it('with the switch off posts nothing and answers from the listing', async () => {
    const server = await shell();
    await remember(server.port, false);
    const post = vi.fn(postToShell);
    start(post);
    const [answer] = await exchange([callTool(1, 'get_problems')], 1);
    expect(callResult(answer)).toMatchObject({ isError: true });
    expect(post).not.toHaveBeenCalled();
  });

  it("asks for the extension to be saved again while the game's settings are of another version", async () => {
    const server = await shell();
    await writeFile(
      join(profile, EDITOR_AGENT_SETTINGS_FILE),
      JSON.stringify({ version: EDITOR_AGENT_SETTINGS_VERSION + 1, enabled: true, port: server.port }),
    );
    const post = vi.fn(postToShell);
    start(post);
    const answers = await exchange([request(1, 'tools/list'), callTool(2, 'get_problems')], 2);
    expect(toolNames(answers.find((answer) => answer.id === 1))).toEqual(['listed_tool']);
    expect(callResult(answers.find((answer) => answer.id === 2))).toEqual({
      content: [{ type: 'text', text: EXTENSION_OUTDATED.text }],
      isError: true,
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('finds the game on the port its settings name now, without a restart', async () => {
    const first = await shell();
    const firstPort = first.port;
    await remember(firstPort);
    start();
    await exchange([initialize(1)], 1);
    await first.close();
    servers = [];
    const [down] = await exchange([callTool(2, 'read_players')], 1);
    expect(callResult(down)).toMatchObject({ isError: true });
    const moved = await shell(async () => ({ text: 'moved', isError: false }));
    expect(moved.port).not.toBe(firstPort);
    await remember(moved.port);
    const [up] = await exchange([callTool(3, 'read_players')], 1);
    expect(callResult(up)).toEqual({ content: [{ type: 'text', text: 'moved' }], isError: false });
  });

  it('writes nothing for a notification', async () => {
    const server = await shell();
    await remember(server.port);
    start();
    const answers = await exchange(
      [{ jsonrpc: '2.0', method: 'notifications/initialized' }, request(1, 'ping')],
      1,
    );
    await settle();
    expect(answers).toEqual([{ jsonrpc: '2.0', id: 1, result: {} }]);
    expect(written).toHaveLength(1);
  });

  it('answers a line that is no JSON with a parse error and keeps serving', async () => {
    const server = await shell();
    await remember(server.port);
    start();
    const [refused] = await exchange(['{"jsonrpc": "2.0", "id": 1,'], 1);
    expect(refused).toMatchObject({ jsonrpc: '2.0', error: { code: PARSE_ERROR } });
    expect(logs).toEqual(['a line was no JSON; answered with a parse error']);
    const [listed] = await exchange([request(2, 'tools/list')], 1);
    expect(toolNames(listed)).toEqual(['live_tool']);
  });

  it('answers a request it cannot send with an error carrying its id, and keeps serving', async () => {
    const server = await shell();
    await remember(server.port);
    start();
    // A method with a control character is no valid value for the header that mirrors it.
    const meta = { [PROTOCOL_VERSION_META]: MODERN, [CLIENT_CAPABILITIES_META]: {} };
    const [failed] = await exchange([request(1, 'tools/\u0007list', { _meta: meta })], 1);
    expect(failed).toEqual(failure(1, RELAY_FAILED_TEXT));
    const [listed] = await exchange([request(2, 'tools/list')], 1);
    expect(toolNames(listed)).toEqual(['live_tool']);
  });

  it('reports a live server that answers no JSON-RPC by its status, not as a game that is not running', async () => {
    await remember(await plainServer(HTTP_INTERNAL_ERROR));
    start();
    const answers = await exchange(
      [{ jsonrpc: '2.0', method: 'notifications/initialized' }, callTool(1, 'apply_edits')],
      1,
    );
    expect(answers).toEqual([failure(1, expect.stringContaining(`HTTP ${HTTP_INTERNAL_ERROR}`))]);
    expect(logs.some((line) => line.includes(`HTTP ${HTTP_INTERNAL_ERROR}`))).toBe(true);
    await remember(await plainServer(HTTP_PAYLOAD_TOO_LARGE));
    const [tooLarge] = await exchange([callTool(2, 'apply_edits')], 1);
    expect(tooLarge).toEqual(failure(2, expect.stringContaining('too large')));
  });

  it('answers a call the game keeps past the wait of a POST as timed out, not as a game that is not running', async () => {
    await remember(await plainServer());
    start(postToShellWithin(SHORT_POST_MS));
    const [late] = await exchange([callTool(1, 'apply_edits')], 1);
    expect(late).toEqual(failure(1, expect.stringContaining('may still run')));
  });

  it('drops a call the client cancelled and lets the server stop it', async () => {
    let stopped = false;
    const server = await shell(
      (_name, _args, signal) =>
        new Promise<ToolAnswer>((resolve) =>
          signal.addEventListener('abort', () => {
            stopped = true;
            resolve({ text: 'late', isError: false });
          }),
        ),
    );
    await remember(server.port);
    start();
    input.write(`${JSON.stringify(callTool(7, 'apply_edits'))}\n`);
    await settle();
    input.write(
      `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7 } })}\n`,
    );
    await vi.waitFor(() => expect(stopped).toBe(true));
    await settle();
    expect(written).toEqual([]);
  });

  it('ends once its input closes', async () => {
    start();
    input.end();
    await expect(running).resolves.toBeUndefined();
  });
});
