import { PortsTakenError } from './http.js';
import type { EditorAgentSettings } from './settings.js';
import {
  type AgentOverrides,
  agentPorts,
  type EditorAgentFailure,
  type EditorAgentStatus,
  SYSTEM_PICKED_PORT,
} from './switch.js';

/** What went wrong: a server did not start, or the player's choice was not remembered. */
export type LifetimeProblem = 'notStarted' | 'notRemembered';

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
  /** Says why a server did not start, or why the settings were not written, for the shell's log. */
  readonly report: (problem: LifetimeProblem, error: unknown) => void;
}

/** The server's switch, on at launch when remembered or forced, then as the player sets it. The server
 *  runs while the switch is on and the page has a map open in the editor. */
export interface EditorAgentLifetime {
  status(): EditorAgentStatus;
  setEnabled(on: boolean): Promise<EditorAgentStatus>;
  /** The page opened a map in the editor, or left the editor; a crash or another document leaves it. */
  setEditorOpen(open: boolean): Promise<EditorAgentStatus>;
  /** Calls `listener` with each new status; the answer stops it. */
  subscribe(listener: (status: EditorAgentStatus) => void): () => void;
  /** Stops the server for good, on quit. */
  close(): Promise<void>;
}

export function createEditorAgentLifetime(setup: EditorAgentLifetimeSetup): EditorAgentLifetime {
  const { overrides } = setup;
  let remembered = setup.settings.read();
  let enabled = overrides.forcedOn || remembered.enabled;
  let editorOpen = false;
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
  /** Writes the settings; a write that fails leaves the server as it is and the choice unremembered,
   *  so the next change tries again. */
  const remember = (next: Partial<Pick<EditorAgentSettings, 'enabled' | 'port'>>): void => {
    const changed = { ...remembered, ...next };
    if (changed.enabled === remembered.enabled && changed.port === remembered.port) return;
    try {
      setup.settings.write(changed);
      remembered = changed;
    } catch (error) {
      setup.report('notRemembered', error);
    }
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
    let started: AgentListener;
    try {
      started = await setup.listen(agentPorts(first));
    } catch (error) {
      expected = first;
      failed = error instanceof PortsTakenError ? 'portsTaken' : 'notStarted';
      setup.report('notStarted', error);
      return;
    }
    listener = started;
    expected = first === SYSTEM_PICKED_PORT ? started.port : first;
    // A port the environment named is never remembered.
    if (overrides.port === null) remember({ port: started.port });
  };
  const stop = async (): Promise<void> => {
    failed = null;
    const running = listener;
    if (running === null) return;
    listener = null;
    setup.stopCalls();
    await running.close();
  };
  /** Starts or stops the server to match the switch and the editor. */
  const follow = (): Promise<void> => (enabled && editorOpen ? start() : stop());
  /** Runs `step` after the steps before it, so quick switching never starts two servers. */
  const inTurn = (step: () => Promise<void>): Promise<EditorAgentStatus> => {
    const done = queue.then(step).then(changed);
    queue = done.catch(() => undefined);
    return done;
  };

  return {
    status,
    setEnabled: (on) =>
      inTurn(async () => {
        if (closed) return;
        enabled = on;
        await follow();
        remember({ enabled: on });
      }),
    setEditorOpen: (open) =>
      inTurn(async () => {
        editorOpen = open;
        await follow();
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
