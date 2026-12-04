import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROFILE_NAME, resolveShellRoots, shellProfileRoot } from '../src/paths.js';

// Expectations go through `join`/`resolve` too: Windows adds a drive letter and backslashes.
describe('resolveShellRoots', () => {
  const resourcesPath = resolve('/Applications/OpenNorthland.app/Contents/Resources');
  const repoRoot = resolve('/checkout');

  it('serves a packaged app from its resources, whatever the environment says', () => {
    const roots = resolveShellRoots({
      packaged: true,
      resourcesPath,
      repoRoot,
      contentDirOverride: resolve('/elsewhere'),
    });
    expect(roots).toEqual({
      appRoot: join(resourcesPath, 'app'),
      contentRoot: join(resourcesPath, 'content'),
    });
  });

  it("serves a dev run from the checkout's builds", () => {
    const roots = resolveShellRoots({
      packaged: false,
      resourcesPath: resolve('/electron/resources'),
      repoRoot,
      contentDirOverride: undefined,
    });
    expect(roots).toEqual({
      appRoot: join(repoRoot, 'packages', 'app', 'dist'),
      contentRoot: join(repoRoot, 'content'),
    });
  });

  it('takes the content override as absolute or repo-relative, like Vite', () => {
    const base = { packaged: false, resourcesPath: resolve('/electron/resources'), repoRoot };
    const absolute = resolve('/tmp/out');
    expect(resolveShellRoots({ ...base, contentDirOverride: absolute }).contentRoot).toBe(absolute);
    expect(resolveShellRoots({ ...base, contentDirOverride: 'out/fresh' }).contentRoot).toBe(
      join(repoRoot, 'out', 'fresh'),
    );
  });
});

describe('shellProfileRoot', () => {
  it("is named as Electron names the profile: package.json's productName, else its name", () => {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(PROFILE_NAME).toBe(manifest.productName ?? manifest.name);
  });

  it("lies in each platform's application data folder", () => {
    expect(shellProfileRoot('darwin', {}, '/Users/viking')).toBe(
      '/Users/viking/Library/Application Support/@open-northland/desktop',
    );
    expect(
      shellProfileRoot('win32', { APPDATA: 'C:\\Users\\viking\\AppData\\Roaming' }, 'C:\\Users\\viking'),
    ).toBe('C:\\Users\\viking\\AppData\\Roaming\\@open-northland\\desktop');
    expect(shellProfileRoot('win32', {}, 'C:\\Users\\viking')).toBe(
      'C:\\Users\\viking\\AppData\\Roaming\\@open-northland\\desktop',
    );
    expect(shellProfileRoot('linux', {}, '/home/viking')).toBe(
      '/home/viking/.config/@open-northland/desktop',
    );
    expect(shellProfileRoot('linux', { XDG_CONFIG_HOME: '/data/config' }, '/home/viking')).toBe(
      '/data/config/@open-northland/desktop',
    );
  });
});
