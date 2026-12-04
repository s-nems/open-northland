import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { DEFAULT_AGENT_PORT, HIGHEST_PORT } from './switch.js';

/** The editor agent switch as the player left it, kept in the profile so a relaunch keeps it. */
export const EDITOR_AGENT_SETTINGS_FILE = 'editor-agent.json';
/** Installed Claude Desktop extensions read the file too and outlive a game update: a proxy that finds
 *  another version asks the player to save the extension again instead of reading the switch. */
export const EDITOR_AGENT_SETTINGS_VERSION = 1;

export interface EditorAgentSettings {
  readonly version: typeof EDITOR_AGENT_SETTINGS_VERSION;
  readonly enabled: boolean;
  /** The port the server last listened on, tried first at its next start. */
  readonly port: number;
}

export const FIRST_AGENT_SETTINGS: EditorAgentSettings = {
  version: EDITOR_AGENT_SETTINGS_VERSION,
  enabled: false,
  port: DEFAULT_AGENT_PORT,
};

const isPort = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= HIGHEST_PORT;

/** Anything but this version's exact shape starts over: off, on the default port. */
export function parseEditorAgentSettings(raw: unknown): EditorAgentSettings {
  if (typeof raw !== 'object' || raw === null) return FIRST_AGENT_SETTINGS;
  const record = raw as Record<string, unknown>;
  if (
    record.version !== EDITOR_AGENT_SETTINGS_VERSION ||
    typeof record.enabled !== 'boolean' ||
    !isPort(record.port)
  )
    return FIRST_AGENT_SETTINGS;
  return { version: EDITOR_AGENT_SETTINGS_VERSION, enabled: record.enabled, port: record.port };
}

/** The settings file as a stdio proxy reads it: this version's settings, or one another build wrote. */
export type ProxySettingsRead =
  | { readonly kind: 'settings'; readonly settings: EditorAgentSettings }
  | { readonly kind: 'otherVersion' };

function readRaw(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export function readEditorAgentSettings(path: string): EditorAgentSettings {
  return parseEditorAgentSettings(readRaw(path));
}

/** Like {@link readEditorAgentSettings}, but a file whose numeric version is not this one's is told
 *  apart from a switch that is off. */
export function readProxySettings(path: string): ProxySettingsRead {
  const raw = readRaw(path);
  const version = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).version : null;
  if (typeof version === 'number' && version !== EDITOR_AGENT_SETTINGS_VERSION)
    return { kind: 'otherVersion' };
  return { kind: 'settings', settings: parseEditorAgentSettings(raw) };
}

export function writeEditorAgentSettings(path: string, settings: EditorAgentSettings): void {
  const staged = `${path}.tmp`;
  writeFileSync(staged, JSON.stringify(settings));
  renameSync(staged, path);
}
