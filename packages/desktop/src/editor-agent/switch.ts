/** `1` turns the editor agent's switch on at launch, whatever the profile remembers; the player can
 *  switch it off, and neither is remembered. The server still runs only while a map is open in the
 *  editor. */
export const EDITOR_AGENT_ENV = 'ON_EDITOR_AGENT';
/** A port to listen on first in place of the remembered one, never remembered; `0` lets the system pick. */
export const EDITOR_AGENT_PORT_ENV = 'ON_EDITOR_AGENT_PORT';

/** The port an agent's client is told to call, in the private range and used by no tool we know of. */
export const DEFAULT_AGENT_PORT = 52847;
/** How many ports after the first are tried while each is taken. */
export const FALLBACK_PORTS = 10;
export const SYSTEM_PICKED_PORT = 0;
export const HIGHEST_PORT = 65535;

/** Why a server the player switched on holds no port: every port it tried was taken, or it failed. */
export type EditorAgentFailure = 'portsTaken' | 'notStarted';

/** The switch as the page shows it. */
export interface EditorAgentStatus {
  readonly enabled: boolean;
  /** The port the server listens on; null while it holds none. */
  readonly port: number | null;
  /** The port this start tried first, the one the player's clients were told: a `port` beside it means
   *  the address changed. */
  readonly defaultPort: number;
  readonly failed?: EditorAgentFailure;
}

/** What the environment overrides for a test run. */
export interface AgentOverrides {
  readonly forcedOn: boolean;
  /** The port to try first, null to take the remembered one. */
  readonly port: number | null;
}

export function agentOverrides(env: Readonly<Record<string, string | undefined>>): AgentOverrides {
  const named = env[EDITOR_AGENT_PORT_ENV]?.trim() ?? '';
  const port = named === '' ? Number.NaN : Number(named);
  const valid = Number.isInteger(port) && port >= SYSTEM_PICKED_PORT && port <= HIGHEST_PORT;
  return { forcedOn: env[EDITOR_AGENT_ENV] === '1', port: valid ? port : null };
}

/** The ports to try in order from `first`: it and the ten after it, or the system's pick for `0`. */
export function agentPorts(first: number): readonly number[] {
  if (first === SYSTEM_PICKED_PORT) return [SYSTEM_PICKED_PORT];
  const start =
    Number.isInteger(first) && first > SYSTEM_PICKED_PORT && first + FALLBACK_PORTS <= HIGHEST_PORT
      ? first
      : DEFAULT_AGENT_PORT;
  return Array.from({ length: FALLBACK_PORTS + 1 }, (_, at) => start + at);
}
