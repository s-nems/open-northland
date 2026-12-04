import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { EDITOR_AGENT_LISTING_FILE, parseAgentListing } from '../listing.js';
import { BUNDLE_ICON_FILE, BUNDLE_SERVER_DIR, bundleManifest, PROXY_FILE } from './manifest.js';
import { zipArchive } from './zip.js';

/** The file name the save dialog offers. */
export const CLAUDE_BUNDLE_NAME = 'northland-editor.mcpb';
export const CLAUDE_BUNDLE_EXTENSION = 'mcpb';
const MANIFEST_FILE = 'manifest.json';
const JSON_INDENT = 2;

export interface BundleSources {
  /** The folder of `main.cjs`, which holds the proxy and the listing. */
  readonly bundleDir: string;
  /** The web app's square icon; a bundle without it installs all the same. */
  readonly iconPath: string;
  /** The game's version. */
  readonly version: string;
}

/** How the save dialog for the bundle ended, as the page reads it. */
export type ClaudeBundleSave =
  | { readonly kind: 'saved'; readonly name: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed' };

const optionalFile = (path: string): Promise<Uint8Array | null> => readFile(path).catch(() => null);

/** The `.mcpb` for Claude Desktop, put together from the built proxy and listing and the game's
 *  version, so the bundle a player saves always matches the game that saved it. */
export async function claudeDesktopBundle({
  bundleDir,
  iconPath,
  version,
}: BundleSources): Promise<Uint8Array> {
  const listingBytes = await readFile(join(bundleDir, EDITOR_AGENT_LISTING_FILE));
  const listing = parseAgentListing(listingBytes.toString('utf8'));
  const proxy = await readFile(join(bundleDir, PROXY_FILE));
  const icon = await optionalFile(iconPath);
  const manifest = bundleManifest({ listing, version, withIcon: icon !== null });
  return zipArchive([
    { name: MANIFEST_FILE, bytes: Buffer.from(`${JSON.stringify(manifest, null, JSON_INDENT)}\n`) },
    { name: `${BUNDLE_SERVER_DIR}/${PROXY_FILE}`, bytes: proxy },
    { name: `${BUNDLE_SERVER_DIR}/${EDITOR_AGENT_LISTING_FILE}`, bytes: listingBytes },
    ...(icon === null ? [] : [{ name: BUNDLE_ICON_FILE, bytes: icon }]),
  ]);
}

export interface ClaudeBundleSaverPorts {
  /** Asks the player where to save and answers the chosen path, or nothing. */
  show(): Promise<string | undefined>;
  build(): Promise<Uint8Array>;
  write(path: string, bytes: Uint8Array): Promise<void>;
  /** Logs why a save failed. */
  report(error: unknown): void;
  exists(path: string): Promise<boolean>;
  /** Shows the file at `path` in the system file manager. */
  reveal(path: string): void;
}

export interface ClaudeBundleSaver {
  save(): Promise<ClaudeBundleSave>;
  /** Shows the last bundle this run saved in the file manager; false when none was saved or it is gone. */
  reveal(): Promise<boolean>;
}

/**
 * The shell's way to save the bundle: only the path the player chose is written. A failure says only
 * that it failed. The saved path stays in the shell, so the page can ask to see the file but never
 * learns where it is.
 */
export function createClaudeBundleSaver(ports: ClaudeBundleSaverPorts): ClaudeBundleSaver {
  let saved: string | null = null;
  return {
    async save() {
      const path = await ports.show();
      if (path === undefined) return { kind: 'cancelled' };
      try {
        await ports.write(path, await ports.build());
        saved = path;
        return { kind: 'saved', name: basename(path) };
      } catch (error) {
        ports.report(error);
        return { kind: 'failed' };
      }
    },
    async reveal() {
      const path = saved;
      if (path === null || !(await ports.exists(path))) return false;
      ports.reveal(path);
      return true;
    },
  };
}
