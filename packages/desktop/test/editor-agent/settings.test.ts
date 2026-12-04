import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EDITOR_AGENT_SETTINGS_FILE,
  EDITOR_AGENT_SETTINGS_VERSION,
  FIRST_AGENT_SETTINGS,
  parseEditorAgentSettings,
  readEditorAgentSettings,
  readProxySettings,
  writeEditorAgentSettings,
} from '../../src/editor-agent/settings.js';

const MOVED_PORT = 52850;
const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

async function settingsPath(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'northland-agent-settings-'));
  folders.push(folder);
  return join(folder, EDITOR_AGENT_SETTINGS_FILE);
}

describe('the editor agent settings', () => {
  it('reads back what it wrote, atomically, and starts off on the default port without a file', async () => {
    const path = await settingsPath();
    expect(readEditorAgentSettings(path)).toEqual(FIRST_AGENT_SETTINGS);
    const saved = { version: EDITOR_AGENT_SETTINGS_VERSION, enabled: true, port: MOVED_PORT } as const;
    writeEditorAgentSettings(path, saved);
    expect(readEditorAgentSettings(path)).toEqual(saved);
    await expect(readFile(`${path}.tmp`)).rejects.toThrow();
  });

  it('starts over on another version, a wrong field or a damaged file', async () => {
    const good = { version: EDITOR_AGENT_SETTINGS_VERSION, enabled: true, port: MOVED_PORT };
    expect(parseEditorAgentSettings({ ...good, version: EDITOR_AGENT_SETTINGS_VERSION + 1 })).toEqual(
      FIRST_AGENT_SETTINGS,
    );
    expect(parseEditorAgentSettings({ ...good, enabled: 'yes' })).toEqual(FIRST_AGENT_SETTINGS);
    expect(parseEditorAgentSettings({ ...good, port: 0 })).toEqual(FIRST_AGENT_SETTINGS);
    expect(parseEditorAgentSettings({ ...good, port: 1.5 })).toEqual(FIRST_AGENT_SETTINGS);
    expect(parseEditorAgentSettings(null)).toEqual(FIRST_AGENT_SETTINGS);
    const path = await settingsPath();
    await writeFile(path, '{"version":');
    expect(readEditorAgentSettings(path)).toEqual(FIRST_AGENT_SETTINGS);
  });

  it('tells a proxy a file of another version apart from a switch that is off', async () => {
    const path = await settingsPath();
    const other = { version: EDITOR_AGENT_SETTINGS_VERSION + 1, enabled: true, port: MOVED_PORT };
    await writeFile(path, JSON.stringify(other));
    expect(readProxySettings(path)).toEqual({ kind: 'otherVersion' });
    const off = { version: EDITOR_AGENT_SETTINGS_VERSION, enabled: false, port: MOVED_PORT } as const;
    await writeFile(path, JSON.stringify(off));
    expect(readProxySettings(path)).toEqual({ kind: 'settings', settings: off });
    await writeFile(path, '{"version":');
    expect(readProxySettings(path)).toEqual({ kind: 'settings', settings: FIRST_AGENT_SETTINGS });
  });
});
