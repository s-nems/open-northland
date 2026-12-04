import type { AgentListing } from '../listing.js';

/*
 * The `manifest.json` of the MCP Bundle (`.mcpb`, a zip) that installs the stdio proxy in Claude Desktop,
 * after the MCPB manifest specification, revision 0.3: `manifest_version`, `name`, `version`,
 * `description`, `author.name` and `server` (`type`, `entry_point`, `mcp_config.command`) are required,
 * every object is strict, and `${__dirname}` in `mcp_config` is the folder the bundle was unpacked to.
 * Claude Desktop runs a `node` server with the Node.js it ships on macOS and Windows.
 */

export const MANIFEST_VERSION = '0.3';
/** The folder of the bundle that holds the proxy and its listing, as the shell's `dist/` holds them. */
export const BUNDLE_SERVER_DIR = 'server';
export const BUNDLE_ICON_FILE = 'icon.png';
/** The proxy's file name in `dist/` and in the bundle. */
export const PROXY_FILE = 'editor-agent-proxy.cjs';
/** Followed by the game's version, which the proxy's answers report while the game is unreachable. */
export const GAME_VERSION_FLAG = '--game-version';
/** The oldest Node.js the proxy's bundle targets (`scripts/bundle.mjs`). */
export const PROXY_NODE_RANGE = '>=18.0.0';
const HOMEPAGE = 'https://opennorthland.org';
/** A tool's description up to the end of its first sentence, which the install preview shows. */
const FIRST_SENTENCE = /^.*?[.!?](?=\s|$)/s;

export interface McpbTool {
  readonly name: string;
  readonly description: string;
}

export interface McpbManifest {
  readonly manifest_version: typeof MANIFEST_VERSION;
  readonly name: string;
  readonly display_name: string;
  readonly version: string;
  readonly description: string;
  readonly long_description: string;
  readonly author: { readonly name: string; readonly url: string };
  readonly homepage: string;
  readonly icon?: string;
  readonly server: {
    readonly type: 'node';
    readonly entry_point: string;
    readonly mcp_config: { readonly command: 'node'; readonly args: readonly string[] };
  };
  readonly tools: readonly McpbTool[];
  readonly keywords: readonly string[];
  readonly license: string;
  readonly compatibility: {
    readonly platforms: readonly ('darwin' | 'win32' | 'linux')[];
    readonly runtimes: { readonly node: string };
  };
}

export interface ManifestInputs {
  readonly listing: AgentListing;
  /** The game's version; also the bundle's, so a newer game's bundle installs over an older one. */
  readonly version: string;
  readonly withIcon: boolean;
}

const firstSentence = (text: string): string => FIRST_SENTENCE.exec(text)?.[0] ?? text;

export function bundleManifest({ listing, version, withIcon }: ManifestInputs): McpbManifest {
  const entry = `${BUNDLE_SERVER_DIR}/${PROXY_FILE}`;
  return {
    manifest_version: MANIFEST_VERSION,
    name: listing.name,
    display_name: 'Open Northland map editor',
    version,
    description: 'Lets Claude read and edit the map open in the Open Northland map editor.',
    long_description:
      "Connects Claude Desktop to the map editor of Open Northland on this computer. Start the game, open a map in the map editor and switch the AI connection on with the AI button in the editor's top bar. Claude can then read the map and write its rules, places, units, players and texts; every change is an ordinary undo step in the editor.",
    author: { name: 'Open Northland contributors', url: HOMEPAGE },
    homepage: HOMEPAGE,
    ...(withIcon ? { icon: BUNDLE_ICON_FILE } : {}),
    server: {
      type: 'node',
      entry_point: entry,
      mcp_config: { command: 'node', args: [`\${__dirname}/${entry}`, GAME_VERSION_FLAG, version] },
    },
    tools: listing.tools.map(({ name, description }) => ({ name, description: firstSentence(description) })),
    keywords: ['open northland', 'cultures', 'map editor', 'game'],
    license: 'AGPL-3.0-or-later',
    compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: PROXY_NODE_RANGE } },
  };
}
