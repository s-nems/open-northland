import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { ElectronApplication, Page } from 'playwright';
import { test } from 'vitest';
import { EDITOR_AGENT_PORT_ENV } from '../src/editor-agent/switch.js';
import { ORIGINAL_GAME_CHECK_ENV } from '../src/original-game/detect.js';
import { launchShell, openProfile, START_URL, unexpectedConsoleError } from './launch.js';

const MAP = 'magiczny_las';
const OPEN_TIMEOUT_MS = 120_000;
const STEP_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 300_000;
const LEGACY = '2025-11-25';
/** The editor in Polish, silent and windowed, on its rules. */
const EDITOR = `${START_URL}&lang=pol&sound=off&fullscreen=off&editor=${MAP}&stage=rules`;
const BUTTON = '.editor-top__agent';
const SWITCH = '.editor-agent__panel input[role="switch"]';
const FIRST_NOTE = 'Add the first rule';
const SECOND_NOTE = 'Add the second rule';
/** `ON_E2E_SHOTS=<dir>` keeps pictures of the popover and the rollback's question there. */
const SHOTS = process.env.ON_E2E_SHOTS;

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });

const portFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)));
  });

/** A tool call as a command-line client sends it; its text and whether it is a refusal. */
async function callTool(
  port: number,
  name: string,
  args: unknown,
): Promise<{ text: string; isError: boolean }> {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': LEGACY,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: name,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { result: { content: { text: string }[]; isError: boolean } };
  return { text: body.result.content.map((block) => block.text).join('\n'), isError: body.result.isError };
}

const newRule = (note: string, label: string) => ({
  note,
  ops: [
    {
      op: 'create',
      type: 'rule',
      value: { label, conditions: [{ kind: 'always' }], actions: [{ kind: 'winMatch', seat: 0 }] },
    },
  ],
});

/** The documents an edit of the rules stage changes, as one text to compare. */
const documents = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const editor = window.__opennorthlandEditor;
    if (editor === undefined) throw new Error('No editor');
    const { model } = editor;
    return JSON.stringify([model.main.script, model.main.texts, model.main.briefing, model.editor]);
  });

/** Opens the AI popover, asks for the rollback and answers the question with its danger button. */
async function rollBack(page: Page, shot: (name: string) => Promise<void>): Promise<string> {
  await page.locator(BUTTON).click();
  await page.locator('.editor-agent__back').waitFor();
  await shot('popover');
  await page.locator('.editor-agent__back').click();
  const dialog = page.locator('dialog.editor-dialog[open]');
  await dialog.waitFor();
  const asked = (await dialog.textContent()) ?? '';
  // The question opens on „Anuluj”, so Enter keeps the map.
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Anuluj');
  await shot('dialog');
  await dialog.getByRole('button', { name: 'Cofnij zmiany' }).click();
  await dialog.waitFor({ state: 'detached' });
  return asked;
}

test("the AI popover lists the agent's calls and rolls its chat back with the player's steps between", {
  timeout: TEST_TIMEOUT_MS,
}, async () => {
  const profile = await openProfile('northland-desktop-agent-rollback-');
  const port = await freePort();
  const errors: string[] = [];
  let desktop: ElectronApplication | undefined;
  const shot = async (page: Page, name: string): Promise<void> => {
    if (SHOTS === undefined) return;
    await mkdir(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  };
  try {
    desktop = await launchShell(profile, {
      [ORIGINAL_GAME_CHECK_ENV]: '0',
      [EDITOR_AGENT_PORT_ENV]: String(port),
    });
    const page = await desktop.firstWindow();
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (unexpectedConsoleError(message)) errors.push(message.text());
    });
    await page.goto(EDITOR);
    await page.waitForFunction(
      () => document.querySelector('.boot-card') === null && window.__opennorthlandEditor !== undefined,
      null,
      { timeout: OPEN_TIMEOUT_MS },
    );
    await page.locator(BUTTON).click();
    await page.locator(SWITCH).click();
    await page.locator(`${BUTTON}[data-state="on"]`).waitFor();
    await page.locator(BUTTON).click();

    const before = await documents(page);
    for (const [note, label] of [
      [FIRST_NOTE, 'First from the agent'],
      [SECOND_NOTE, 'Second from the agent'],
    ] as const) {
      const written = await callTool(port, 'apply_edits', newRule(note, label));
      assert.equal(written.isError, false, written.text);
    }
    // The player's own step after the agent's: a new folder.
    await page.locator('.editor-rules__newfolder').click();
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      () => window.__opennorthlandEditor?.history.nextUndo?.name.key !== 'rules.steps.agent',
    );
    const after = await documents(page);

    await page.locator(BUTTON).click();
    await page.locator('.editor-agent__changed', { hasText: 'Agent zmienił mapę w 2 krokach.' }).waitFor();
    const rows = await page.locator('.editor-agent__call[data-kind="change"]').allTextContents();
    assert.equal(rows.length, 2);
    assert.match(rows[0] ?? '', /zmiana\s*apply_edits\s*Add the second rule/);
    assert.match(rows[1] ?? '', /zmiana\s*apply_edits\s*Add the first rule/);
    await page.locator(BUTTON).click();

    const asked = await rollBack(page, (name) => shot(page, name));
    assert.match(asked, /Zostaną cofnięte 3 kroki/);
    assert.match(asked, /W tym 1 Twój/);
    assert.equal(await documents(page), before, 'the map stands as before the first write');
    const toast = page.locator('.editor-toast');
    assert.match((await toast.textContent()) ?? '', /^Cofnięto 3 kroki/);
    await toast.getByRole('button', { name: 'Przywróć' }).click();
    assert.equal(await documents(page), after, '„Przywróć” redoes every step the rollback undid');

    await rollBack(page, async () => undefined);
    assert.equal(await documents(page), before);
    const read = await callTool(port, 'read_script', {});
    assert.equal(read.isError, false, read.text);
    assert.match(
      read.text.split('\n')[0] ?? '',
      new RegExp(`\\| the player undid your steps "${SECOND_NOTE}", "${FIRST_NOTE}"`),
    );
    assert.deepEqual(errors, []);
  } finally {
    await desktop?.close();
    await rm(profile, { recursive: true, force: true });
  }
  assert.ok(await portFree(port), 'the server lets its port go when the shell quits');
});
