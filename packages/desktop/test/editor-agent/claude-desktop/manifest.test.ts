import type { ListedTool } from '@open-northland/editor-agent/tools';
import { describe, expect, it } from 'vitest';
import {
  BUNDLE_ICON_FILE,
  bundleManifest,
  GAME_VERSION_FLAG,
} from '../../../src/editor-agent/claude-desktop/manifest.js';
import type { AgentListing } from '../../../src/editor-agent/listing.js';

/** The folder the bundle was unpacked to, as `mcp_config` names it. */
const DIRNAME = `\${__dirname}/`;
const GAME_VERSION = '0.9.1';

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
  const manifest = bundleManifest({ listing: LISTING, version: GAME_VERSION, withIcon: true });

  it("carries the game's version, so a newer game's bundle installs over an older one", () => {
    expect(manifest.version).toBe(GAME_VERSION);
  });

  it("runs its entry point with Claude Desktop's Node.js from the unpacked bundle, told the game's version", () => {
    const { server } = manifest;
    expect(server.type).toBe('node');
    expect(server.mcp_config.command).toBe('node');
    expect(server.mcp_config.args).toEqual([
      `${DIRNAME}${server.entry_point}`,
      GAME_VERSION_FLAG,
      GAME_VERSION,
    ]);
  });

  it('names the server as it lists itself and each tool by its first sentence', () => {
    expect(manifest.name).toBe(LISTING.name);
    expect(manifest.tools).toEqual([
      { name: 'get_map_overview', description: 'Call it first, and again after an answer says map_changed.' },
      { name: 'apply_edits', description: 'Writes rules (r12, p3.5) in one batch' },
    ]);
  });

  it('names the icon it carries, and no icon it does not', () => {
    expect(manifest.icon).toBe(BUNDLE_ICON_FILE);
    expect(bundleManifest({ listing: LISTING, version: GAME_VERSION, withIcon: false })).not.toHaveProperty(
      'icon',
    );
  });
});
