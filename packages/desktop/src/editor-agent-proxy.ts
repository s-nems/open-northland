import { homedir } from 'node:os';
import { join } from 'node:path';
import { GAME_VERSION_FLAG } from './editor-agent/claude-desktop/manifest.js';
import { EDITOR_AGENT_PROFILE_ENV, runProxy } from './editor-agent/claude-desktop/proxy.js';
import { type AgentListing, EDITOR_AGENT_LISTING_FILE, readAgentListing } from './editor-agent/listing.js';
import { EDITOR_AGENT_SETTINGS_FILE } from './editor-agent/settings.js';
import { shellProfileRoot } from './paths.js';

// The stdio bridge Claude Desktop runs from the extension bundle, with its own Node.js, not Electron's;
// `scripts/bundle.mjs` emits it as one dependency-free file beside the listing it answers from.

const UNKNOWN_VERSION = '0.0.0';
const FAILED_EXIT_CODE = 1;

const log = (line: string): void => {
  process.stderr.write(`northland-editor proxy: ${line}\n`);
};

const flagAt = process.argv.indexOf(GAME_VERSION_FLAG);
const version = (flagAt < 0 ? undefined : process.argv[flagAt + 1]) ?? UNKNOWN_VERSION;
const profile =
  process.env[EDITOR_AGENT_PROFILE_ENV] ?? shellProfileRoot(process.platform, process.env, homedir());

let listing: AgentListing | null = null;
try {
  listing = readAgentListing(join(__dirname, EDITOR_AGENT_LISTING_FILE));
} catch (error) {
  log(
    `the tool listing beside the proxy is unreadable (${error instanceof Error ? error.message : 'unknown'})`,
  );
  process.exitCode = FAILED_EXIT_CODE;
}
if (listing !== null)
  void runProxy({
    input: process.stdin,
    output: process.stdout,
    log,
    listing,
    version,
    settingsPath: join(profile, EDITOR_AGENT_SETTINGS_FILE),
  });
