import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  claudeDesktopBundle,
  createClaudeBundleSaver,
} from '../../../src/editor-agent/claude-desktop/bundle.js';
import { PROXY_FILE } from '../../../src/editor-agent/claude-desktop/manifest.js';
import { EDITOR_AGENT_LISTING_FILE } from '../../../src/editor-agent/listing.js';
import { unzip } from './support.js';

const LISTING = JSON.stringify({
  name: 'northland-editor',
  instructions: 'Instructions.',
  tools: [
    {
      name: 'read_script',
      description: 'Reads.',
      inputSchema: { type: 'object' },
      annotations: { readOnlyHint: true },
    },
  ],
});
const PROXY = '"use strict";\n';
const ICON = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'northland-bundle-'));
  await writeFile(join(dir, EDITOR_AGENT_LISTING_FILE), LISTING);
  await writeFile(join(dir, PROXY_FILE), PROXY);
  await writeFile(join(dir, 'icon.png'), ICON);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe('claudeDesktopBundle', () => {
  it('packs the manifest, the proxy beside its listing and the icon, at the paths the manifest names', async () => {
    const files = unzip(
      await claudeDesktopBundle({ bundleDir: dir, iconPath: join(dir, 'icon.png'), version: '1.2.3' }),
    );
    expect([...files.keys()]).toEqual([
      'manifest.json',
      `server/${PROXY_FILE}`,
      `server/${EDITOR_AGENT_LISTING_FILE}`,
      'icon.png',
    ]);
    const manifest = JSON.parse(files.get('manifest.json')?.toString('utf8') ?? '{}');
    expect(manifest).toMatchObject({ name: 'northland-editor', version: '1.2.3', icon: 'icon.png' });
    expect(files.has(manifest.server.entry_point)).toBe(true);
    expect(files.get(`server/${PROXY_FILE}`)?.toString('utf8')).toBe(PROXY);
    expect(files.get(`server/${EDITOR_AGENT_LISTING_FILE}`)?.toString('utf8')).toBe(LISTING);
    expect(files.get('icon.png')).toEqual(ICON);
  });

  it('leaves the icon out when the app has none', async () => {
    const files = unzip(
      await claudeDesktopBundle({ bundleDir: dir, iconPath: join(dir, 'missing.png'), version: '1.2.3' }),
    );
    expect(files.has('icon.png')).toBe(false);
    expect(JSON.parse(files.get('manifest.json')?.toString('utf8') ?? '{}')).not.toHaveProperty('icon');
  });
});

describe('createClaudeBundleSaver', () => {
  const bytes = new Uint8Array([1, 2, 3]);

  it('writes the bundle only to the path the player chose and names the file', async () => {
    const write = vi.fn(async () => undefined);
    const save = createClaudeBundleSaver(
      async () => '/chosen/northland-editor.mcpb',
      async () => bytes,
      write,
      vi.fn(),
    );
    await expect(save()).resolves.toEqual({ kind: 'saved', name: 'northland-editor.mcpb' });
    expect(write).toHaveBeenCalledWith('/chosen/northland-editor.mcpb', bytes);
  });

  it('builds and writes nothing when the player cancels', async () => {
    const build = vi.fn(async () => bytes);
    const write = vi.fn(async () => undefined);
    const save = createClaudeBundleSaver(async () => undefined, build, write, vi.fn());
    await expect(save()).resolves.toEqual({ kind: 'cancelled' });
    expect(build).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('says only that it failed, and reports why to the log', async () => {
    const report = vi.fn();
    const save = createClaudeBundleSaver(
      async () => '/chosen/x.mcpb',
      async () => bytes,
      async () => {
        throw new Error('disk full');
      },
      report,
    );
    await expect(save()).resolves.toEqual({ kind: 'failed' });
    expect(report).toHaveBeenCalledWith(new Error('disk full'));
  });
});
