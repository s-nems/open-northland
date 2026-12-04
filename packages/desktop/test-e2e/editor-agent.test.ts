import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { ElectronApplication, Page } from 'playwright';
import { test } from 'vitest';
import { EDITOR_AGENT_ENV, EDITOR_AGENT_PORT_ENV } from '../src/editor-agent/switch.js';
import { ORIGINAL_GAME_CHECK_ENV } from '../src/original-game/detect.js';
import { launchShell, MENU, openProfile, unexpectedConsoleError } from './launch.js';

const MAP = 'magiczny_las';
const OPEN_TIMEOUT_MS = 120_000;
const STEP_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 300_000;
const MODERN = '2026-07-28';
const LEGACY = '2025-11-25';
const RULE_LABEL = 'Probe from the agent';
const NOTE = 'Add a probe rule';
const SEAT = 0;
const SPOT_COUNT = 3;
const UNIT_JOB = 'carrier';
const UNIT_NOTE = 'Add a carrier by the headquarters';

interface Posted {
  readonly status: number;
  readonly body: {
    readonly result?: Record<string, unknown>;
    readonly error?: { readonly code: number };
  } | null;
}

/** Posts one JSON-RPC message to the shell's server as a command-line client would. */
async function post(
  port: number,
  message: unknown,
  headers: Readonly<Record<string, string>> = {},
): Promise<Posted> {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: JSON.stringify(message),
  });
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : JSON.parse(text) };
}

/** A tool call in the handshake revisions; its text and whether it is a refusal. */
async function callTool(
  port: number,
  name: string,
  args: unknown,
): Promise<{ text: string; isError: boolean }> {
  const { status, body } = await post(
    port,
    { jsonrpc: '2.0', id: name, method: 'tools/call', params: { name, arguments: args } },
    { 'mcp-protocol-version': LEGACY },
  );
  assert.equal(status, 200);
  const result = body?.result as { content: { text: string }[]; isError: boolean };
  return { text: result.content.map((block) => block.text).join('\n'), isError: result.isError };
}

/** A drawn line of the rules list; the list draws only the lines in view, each naming the list's length. */
const RULE_LINE = '.editor-rules__line';

async function listedLines(page: Page): Promise<number> {
  const size = await page.locator(RULE_LINE).first().getAttribute('aria-setsize');
  assert.ok(size !== null, 'the rules list is drawn');
  return Number(size);
}

const portFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
  });

test('an agent reads and edits the map open in the editor over the shell server', {
  timeout: TEST_TIMEOUT_MS,
}, async () => {
  const profile = await openProfile('northland-desktop-agent-');
  let desktop: ElectronApplication | undefined;
  const errors: string[] = [];
  let port = 0;
  try {
    desktop = await launchShell(profile, {
      [ORIGINAL_GAME_CHECK_ENV]: '0',
      [EDITOR_AGENT_ENV]: '1',
      [EDITOR_AGENT_PORT_ENV]: '0',
    });
    const page: Page = await desktop.firstWindow();
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (unexpectedConsoleError(message)) errors.push(message.text());
    });
    await page.goto(MENU);
    await page.locator('[data-nav-id="newGame"]').waitFor({ timeout: OPEN_TIMEOUT_MS });
    // The environment holds the switch on, but nothing serves before the editor opens a map.
    const inMenu = await page.evaluate(() => window.desktop?.editorAgent?.status());
    assert.deepEqual({ enabled: inMenu?.enabled, port: inMenu?.port }, { enabled: true, port: null });

    await page.goto(`${MENU}&editor=${MAP}&stage=rules`);
    await page.waitForFunction(
      () => document.querySelector('.boot-card') === null && window.__opennorthlandEditor !== undefined,
      null,
      { timeout: OPEN_TIMEOUT_MS },
    );
    const status = await page.evaluate(() => window.desktop?.editorAgent?.status());
    assert.equal(status?.enabled, true);
    assert.ok(typeof status?.port === 'number' && status.port > 0, 'the server holds a port');
    port = status.port;

    // A browser page never reaches the server, whatever it sends.
    const fromPage = await post(
      port,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { origin: 'https://example.com' },
    );
    assert.equal(fromPage.status, 403);

    const initialized = await post(port, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: 'e2e', version: '0' } },
    });
    assert.equal(initialized.body?.result?.protocolVersion, LEGACY);
    const serverInfo = initialized.body?.result?.serverInfo as { name: string } | undefined;
    assert.equal(serverInfo?.name, 'northland-editor');
    assert.equal((await post(port, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    const listed = await post(
      port,
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { 'mcp-protocol-version': LEGACY },
    );
    const tools =
      (listed.body?.result?.tools as { name: string; annotations: { readOnlyHint: boolean } }[]) ?? [];
    assert.ok(tools.some((tool) => tool.name === 'apply_edits' && !tool.annotations.readOnlyHint));
    assert.ok(tools.some((tool) => tool.name === 'get_map_overview' && tool.annotations.readOnlyHint));

    // The stateless revision reads the map with no handshake.
    const overview = await post(
      port,
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'get_map_overview',
          arguments: {},
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      },
      { 'mcp-protocol-version': MODERN, 'mcp-method': 'tools/call', 'mcp-name': 'get_map_overview' },
    );
    const read = overview.body?.result as {
      content: { text: string }[];
      isError: boolean;
      resultType: string;
    };
    assert.equal(read.resultType, 'complete');
    assert.equal(read.isError, false, read.content[0]?.text);
    assert.match(read.content[0]?.text ?? '', /^map "[^"]+" \| scope main \| rev \d+/);
    assert.match(
      read.content[0]?.text ?? '',
      /^Player: looking at scope main, nodes \d+,\d+ to \d+,\d+; nothing selected\.$/m,
    );

    const lines = await listedLines(page);
    const written = await callTool(port, 'apply_edits', {
      note: NOTE,
      ops: [
        {
          op: 'create',
          type: 'rule',
          value: {
            label: RULE_LABEL,
            conditions: [{ kind: 'always' }],
            actions: [{ kind: 'winMatch', seat: 0 }],
          },
        },
      ],
    });
    assert.equal(written.isError, false, written.text);
    const landed = await page.evaluate((label) => {
      const editor = window.__opennorthlandEditor;
      if (editor === undefined) throw new Error('No editor');
      const { model, history } = editor;
      const rule = model.main.script.folders
        .flatMap((folder) => folder.rules)
        .find((row) => row.label === label);
      return { rule: rule !== undefined, step: history.nextUndo?.name ?? null };
    }, RULE_LABEL);
    assert.deepEqual(landed, { rule: true, step: { key: 'rules.steps.agent', params: { note: NOTE } } });
    // The rules stage redraws from the model's change as it does for the player's own edit.
    await page.waitForFunction(
      ({ line, before }) => document.querySelector(`${line}[aria-setsize="${before + 1}"]`) !== null,
      { line: RULE_LINE, before: lines },
    );

    // The page places on the world it builds from the documents as they stand, the agent's write included.
    const spots = await callTool(port, 'find_spots', {
      for: 'person',
      near: { seat: SEAT },
      count: SPOT_COUNT,
    });
    assert.equal(spots.isError, false, spots.text);
    const first = /^1\. (\d+),(\d+)/m.exec(spots.text);
    assert.ok(first !== null, spots.text);
    const spot = { hx: Number(first[1]), hy: Number(first[2]) };
    const node = `${spot.hx},${spot.hy}`;
    const placed = await callTool(port, 'apply_edits', {
      note: UNIT_NOTE,
      ops: [{ op: 'create', type: 'unit', value: { kind: 'person', seat: SEAT, job: UNIT_JOB, at: node } }],
    });
    assert.equal(placed.isError, false, placed.text);
    const standing = await page.evaluate(
      ({ hx, hy, job }) =>
        (window.__opennorthlandEditor?.model.main.script.units ?? [])
          .filter((unit) => unit.hx === hx && unit.hy === hy && unit.kind === 'person' && unit.job === job)
          .map((unit) => unit.id),
      { ...spot, job: UNIT_JOB },
    );
    assert.equal(standing.length, 1, `one carrier stands on ${node}`);
    const terrain = await callTool(port, 'read_terrain', { at: node });
    assert.equal(terrain.isError, false, terrain.text);
    assert.match(terrain.text, new RegExp(`^standing here: ${standing[0]} person seat ${SEAT} `, 'm'));
    assert.match(terrain.text, new RegExp(`person no \\(blocked by ${standing[0]}, `));
    assert.deepEqual(errors, []);
  } finally {
    await desktop?.close();
    await rm(profile, { recursive: true, force: true });
  }
  assert.ok(port === 0 || (await portFree(port)), 'the server lets its port go when the shell quits');
});
