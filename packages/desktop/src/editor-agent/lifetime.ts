import { PortsTakenError } from './http.js';
import type { EditorAgentSettings } from './settings.js';
import {
  type AgentOverrides,
  agentPorts,
  type EditorAgentFailure,
  type EditorAgentStatus,
  SYSTEM_PICKED_PORT,
} from './switch.js';

/** A listening server as the lifetime holds it. */
export interface AgentListener {
  readonly port: number;
  close(): Promise<void>;
}

export interface EditorAgentLifetimeSetup {
  /** Read once at creation; written on each change of the player's choice or the port bound. */
  readonly settings: { read(): EditorAgentSettings; write(next: EditorAgentSettings): void };
  readonly overrides: AgentOverrides;
  /** Listens on the first free of `ports`; throws `PortsTakenError` when all are taken. */
  readonly listen: (ports: readonly number[]) => Promise<AgentListener>;
  /** Answers the calls under way and waiting that the server stopped, before it stops listening. */
  readonly stopCalls: () => void;
  /** Says why a server did not start, for the shell's log. */
  readonly report: (error: unknown) => void;
}

/** The server's switch: on at launch when remembered or forced, then as the player sets it. */
export interface EditorAgentLifetime {
  status(): EditorAgentStatus;
  /** Starts the server when the switch is on. */
  launch(): Promise<EditorAgentStatus>;
  setEnabled(on: boolean): Promise<EditorAgentStatus>;
  /** Calls `listener` with each new status; the answer stops it. */
  subscribe(listener: (status: EditorAgentStatus) => void): () => void;
  /** Stops the server for good, on quit. */
  close(): Promise<void>;
}

export function createEditorAgentLifetime(setup: EditorAgentLifetimeSetup): EditorAgentLifetime {
  const { overrides } = setup;
  let remembered = setup.settings.read();
  let enabled = overrides.forcedOn || remembered.enabled;
  let listener: AgentListener | null = null;
  let failed: EditorAgentFailure | null = null;
  let closed = false;
  /** The port the next start tries first, which the status reports as the expected one. */
  const firstPort = (): number => overrides.port ?? remembered.port;
  /** The port the running server's start tried first; the system's pick counts as expected. */
  let expected = firstPort();
  const listeners = new Set<(status: EditorAgentStatus) => void>();
  let queue: Promise<unknown> = Promise.resolve();

  const status = (): EditorAgentStatus => ({
    enabled,
    port: listener?.port ?? null,
    defaultPort: expected,
    ...(failed === null ? {} : { failed }),
  });
  const remember = (next: Partial<Pick<EditorAgentSettings, 'enabled' | 'port'>>): void => {
    const changed = { ...remembered, ...next };
    if (changed.enabled === remembered.enabled && changed.port === remembered.port) return;
    remembered = changed;
    setup.settings.write(changed);
  };
  const changed = (): EditorAgentStatus => {
    const now = status();
    for (const each of listeners) each(now);
    return now;
  };

  const start = async (): Promise<void> => {
    if (listener !== null || closed) return;
    const first = firstPort();
    failed = null;
    try {
      const started = await setup.listen(agentPorts(first));
      listener = started;
      expected = first === SYSTEM_PICKED_PORT ? started.port : first;
      // A port the environment named is never remembered.
      if (overrides.port === null) remember({ port: started.port });
    } catch (error) {
      expected = first;
      failed = error instanceof PortsTakenError ? 'portsTaken' : 'notStarted';
      setup.report(error);
    }
  };
  const stop = async (): Promise<void> => {
    failed = null;
    const running = listener;
    if (running === null) return;
    listener = null;
    setup.stopCalls();
    await running.close();
  };
  /** Runs `step` after the steps before it, so quick switching never starts two servers. */
  const inTurn = (step: () => Promise<void>): Promise<EditorAgentStatus> => {
    const done = queue.then(step).then(changed);
    queue = done.catch(() => undefined);
    return done;
  };

  return {
    status,
    launch: () => inTurn(async () => (enabled ? start() : undefined)),
    setEnabled: (on) =>
      inTurn(async () => {
        if (closed) return;
        enabled = on;
        remember({ enabled: on });
        await (on ? start() : stop());
      }),
    subscribe(each) {
      listeners.add(each);
      return () => {
        listeners.delete(each);
      };
    },
    close: async () => {
      await inTurn(async () => {
        await stop();
        closed = true;
      });
    },
  };
}
