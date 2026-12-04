import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { DEFAULT_AGENT_PORT, HIGHEST_PORT } from './switch.js';

/** The editor agent switch as the player left it, kept in the profile so a relaunch starts it again. */
export const EDITOR_AGENT_SETTINGS_FILE = 'editor-agent.json';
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

export function readEditorAgentSettings(path: string): EditorAgentSettings {
  try {
    return parseEditorAgentSettings(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return FIRST_AGENT_SETTINGS;
  }
}

export function writeEditorAgentSettings(path: string, settings: EditorAgentSettings): void {
  const staged = `${path}.tmp`;
  writeFileSync(staged, JSON.stringify(settings));
  renameSync(staged, path);
}
