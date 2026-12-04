/** `1` starts the editor agent's local server; nothing else does yet. */
export const EDITOR_AGENT_ENV = 'ON_EDITOR_AGENT';
/** A port to listen on first; `0` lets the system pick a free one. */
export const EDITOR_AGENT_PORT_ENV = 'ON_EDITOR_AGENT_PORT';

/** The port an agent's client is told to call, in the private range and used by no tool we know of. */
export const DEFAULT_AGENT_PORT = 52847;
/** How many ports after the first are tried while each is taken. */
const FALLBACK_PORTS = 10;
const SYSTEM_PICKED_PORT = 0;
const HIGHEST_PORT = 65535;

/** Whether the server runs and the port it listens on; null while it holds none. */
export interface EditorAgentStatus {
  readonly enabled: boolean;
  readonly port: number | null;
}

export const EDITOR_AGENT_OFF: EditorAgentStatus = { enabled: false, port: null };

/** The ports to try in order, or null while the server is off. */
export function editorAgentPorts(
  env: Readonly<Record<string, string | undefined>>,
): readonly number[] | null {
  if (env[EDITOR_AGENT_ENV] !== '1') return null;
  const named = env[EDITOR_AGENT_PORT_ENV]?.trim() ?? '';
  const asked = named === '' ? DEFAULT_AGENT_PORT : Number(named);
  if (asked === SYSTEM_PICKED_PORT) return [SYSTEM_PICKED_PORT];
  const first =
    Number.isInteger(asked) && asked > SYSTEM_PICKED_PORT && asked + FALLBACK_PORTS <= HIGHEST_PORT
      ? asked
      : DEFAULT_AGENT_PORT;
  return Array.from({ length: FALLBACK_PORTS + 1 }, (_, at) => first + at);
}
