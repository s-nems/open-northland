import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ClaudeBundleSaverPorts,
  claudeDesktopBundle,
  createClaudeBundleSaver,
} from '../../../src/editor-agent/claude-desktop/bundle.js';
import { PROXY_FILE } from '../../../src/editor-agent/claude-desktop/manifest.js';
import { EDITOR_AGENT_LISTING_FILE } from '../../../src/editor-agent/listing.js';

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

const textOf = (bytes: Uint8Array | undefined): string => (bytes === undefined ? '' : strFromU8(bytes));
const bundleOf = (iconPath: string): Promise<Uint8Array> =>
  claudeDesktopBundle({ bundleDir: dir, iconPath, version: '1.2.3' });

describe('claudeDesktopBundle', () => {
  it('packs the manifest, the proxy beside its listing and the icon, at the paths the manifest names', async () => {
    const files = unzipSync(await bundleOf(join(dir, 'icon.png')));
    expect(Object.keys(files)).toEqual([
      'manifest.json',
      `server/${PROXY_FILE}`,
      `server/${EDITOR_AGENT_LISTING_FILE}`,
      'icon.png',
    ]);
    const manifest = JSON.parse(textOf(files['manifest.json']));
    expect(manifest).toMatchObject({ name: 'northland-editor', version: '1.2.3', icon: 'icon.png' });
    expect(files[manifest.server.entry_point]).toBeDefined();
    expect(textOf(files[`server/${PROXY_FILE}`])).toBe(PROXY);
    expect(textOf(files[`server/${EDITOR_AGENT_LISTING_FILE}`])).toBe(LISTING);
    expect(files['icon.png']).toEqual(new Uint8Array(ICON));
  });

  it('gives the same bytes for the same files', async () => {
    const first = await bundleOf(join(dir, 'icon.png'));
    expect(Buffer.from(await bundleOf(join(dir, 'icon.png'))).equals(first)).toBe(true);
  });

  it('leaves the icon out when the app has none', async () => {
    const files = unzipSync(await bundleOf(join(dir, 'missing.png')));
    expect(files['icon.png']).toBeUndefined();
    expect(JSON.parse(textOf(files['manifest.json']))).not.toHaveProperty('icon');
  });
});

describe('createClaudeBundleSaver', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const CHOSEN = '/chosen/northland-editor.mcpb';
  const saverPorts = (overrides: Partial<ClaudeBundleSaverPorts> = {}): ClaudeBundleSaverPorts => ({
    show: async () => CHOSEN,
    build: async () => bytes,
    write: vi.fn(async () => undefined),
    report: vi.fn(),
    exists: async () => true,
    reveal: vi.fn(),
    ...overrides,
  });

  it('writes the bundle only to the path the player chose and names the file', async () => {
    const ports = saverPorts();
    await expect(createClaudeBundleSaver(ports).save()).resolves.toEqual({
      kind: 'saved',
      name: 'northland-editor.mcpb',
    });
    expect(ports.write).toHaveBeenCalledWith(CHOSEN, bytes);
  });

  it('builds and writes nothing when the player cancels', async () => {
    const build = vi.fn(async () => bytes);
    const ports = saverPorts({ show: async () => undefined, build });
    await expect(createClaudeBundleSaver(ports).save()).resolves.toEqual({ kind: 'cancelled' });
    expect(build).not.toHaveBeenCalled();
    expect(ports.write).not.toHaveBeenCalled();
  });

  it('says only that it failed, and reports why to the log', async () => {
    const ports = saverPorts({
      write: async () => {
        throw new Error('disk full');
      },
    });
    await expect(createClaudeBundleSaver(ports).save()).resolves.toEqual({ kind: 'failed' });
    expect(ports.report).toHaveBeenCalledWith(new Error('disk full'));
  });

  it('shows the file it last saved, and only one that was saved and is still there', async () => {
    let present = true;
    const ports = saverPorts({ exists: async () => present });
    const saver = createClaudeBundleSaver(ports);
    await expect(saver.reveal()).resolves.toBe(false);
    await saver.save();
    await expect(saver.reveal()).resolves.toBe(true);
    expect(ports.reveal).toHaveBeenCalledWith(CHOSEN);
    present = false;
    await expect(saver.reveal()).resolves.toBe(false);
    expect(ports.reveal).toHaveBeenCalledTimes(1);
  });

  it('keeps the earlier file to show when a later save fails or is cancelled', async () => {
    let answer: string | undefined = CHOSEN;
    let fails = false;
    const ports = saverPorts({
      show: async () => answer,
      write: async () => {
        if (fails) throw new Error('disk full');
      },
    });
    const saver = createClaudeBundleSaver(ports);
    await saver.save();
    fails = true;
    answer = '/other/x.mcpb';
    await saver.save();
    answer = undefined;
    await saver.save();
    await saver.reveal();
    expect(ports.reveal).toHaveBeenCalledWith(CHOSEN);
  });
});
