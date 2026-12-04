import type { ListedTool } from '@open-northland/editor-agent/tools';
import { describe, expect, it } from 'vitest';
import {
  BUNDLE_ICON_FILE,
  bundleManifest,
  GAME_VERSION_FLAG,
  MANIFEST_VERSION,
} from '../../../src/editor-agent/claude-desktop/manifest.js';
import type { AgentListing } from '../../../src/editor-agent/listing.js';

/*
 * The MCPB manifest specification, revision 0.3, as these checks hold it: the required fields, the
 * fields each strict object admits and the server types. A field outside these lists fails validation.
 */
const REQUIRED = ['manifest_version', 'name', 'version', 'description', 'author', 'server'] as const;
const TOP_LEVEL = new Set([
  ...REQUIRED,
  '$schema',
  'dxt_version',
  'display_name',
  'long_description',
  'repository',
  'homepage',
  'documentation',
  'support',
  'icon',
  'icons',
  'screenshots',
  'localization',
  'tools',
  'tools_generated',
  'prompts',
  'prompts_generated',
  'keywords',
  'license',
  'privacy_policies',
  'compatibility',
  'user_config',
  '_meta',
]);
const AUTHOR = new Set(['name', 'email', 'url']);
const SERVER = new Set(['type', 'entry_point', 'mcp_config']);
const SERVER_TYPES = new Set(['python', 'node', 'binary']);
const MCP_CONFIG = new Set(['command', 'args', 'env', 'platform_overrides']);
const COMPATIBILITY = new Set(['claude_desktop', 'platforms', 'runtimes']);
const PLATFORMS = new Set(['darwin', 'win32', 'linux']);
const TOOL = new Set(['name', 'description']);
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
/** The folder the bundle was unpacked to, as `mcp_config` names it. */
const DIRNAME = `\${__dirname}/`;

const keysWithin = (value: object, allowed: ReadonlySet<string>): string[] =>
  Object.keys(value).filter((key) => !allowed.has(key));

const tool = (name: string, description: string): ListedTool => ({
  name,
  description,
  inputSchema: { type: 'object' },
  annotations: { readOnlyHint: false },
});
const LISTING: AgentListing = {
  name: 'northland-editor',
  instructions: 'Instructions.',
  tools: [
    tool(
      'get_map_overview',
      'Call it first, and again after an answer says map_changed. The open map: size.',
    ),
    tool('apply_edits', 'Writes rules (r12, p3.5) in one batch'),
  ],
};

describe('bundleManifest', () => {
  const manifest = bundleManifest({ listing: LISTING, version: '0.9.1', withIcon: true });

  it('holds the fields the specification requires and no field it does not know', () => {
    for (const field of REQUIRED) expect(manifest[field], field).toBeTruthy();
    expect(manifest.manifest_version).toBe(MANIFEST_VERSION);
    expect(keysWithin(manifest, TOP_LEVEL)).toEqual([]);
    expect(keysWithin(manifest.author, AUTHOR)).toEqual([]);
    expect(manifest.author.name).not.toBe('');
    expect(keysWithin(manifest.server, SERVER)).toEqual([]);
    expect(keysWithin(manifest.server.mcp_config, MCP_CONFIG)).toEqual([]);
    expect(keysWithin(manifest.compatibility, COMPATIBILITY)).toEqual([]);
    for (const listed of manifest.tools) expect(keysWithin(listed, TOOL)).toEqual([]);
    expect(manifest.compatibility.platforms.every((platform) => PLATFORMS.has(platform))).toBe(true);
    expect(manifest.version).toMatch(SEMVER);
    expect(manifest.icon).toBe(BUNDLE_ICON_FILE);
  });

  it("runs its entry point with Claude Desktop's Node.js from the unpacked bundle, told the game's version", () => {
    const { server } = manifest;
    expect(SERVER_TYPES.has(server.type)).toBe(true);
    expect(server.type).toBe('node');
    expect(server.mcp_config.command).toBe('node');
    expect(server.mcp_config.args).toEqual([`${DIRNAME}${server.entry_point}`, GAME_VERSION_FLAG, '0.9.1']);
  });

  it('names the server as it lists itself and each tool by its first sentence', () => {
    expect(manifest.name).toBe(LISTING.name);
    expect(manifest.tools).toEqual([
      { name: 'get_map_overview', description: 'Call it first, and again after an answer says map_changed.' },
      { name: 'apply_edits', description: 'Writes rules (r12, p3.5) in one batch' },
    ]);
  });

  it('names no icon it does not carry', () => {
    expect(bundleManifest({ listing: LISTING, version: '0.9.1', withIcon: false })).not.toHaveProperty(
      'icon',
    );
  });
});
