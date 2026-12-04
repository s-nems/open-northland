import { describe, expect, it } from 'vitest';
import { PortsTakenError } from '../../src/editor-agent/http.js';
import {
  type AgentListener,
  createEditorAgentLifetime,
  type LifetimeProblem,
} from '../../src/editor-agent/lifetime.js';
import {
  EDITOR_AGENT_SETTINGS_VERSION,
  type EditorAgentSettings,
  FIRST_AGENT_SETTINGS,
} from '../../src/editor-agent/settings.js';
import {
  type AgentOverrides,
  DEFAULT_AGENT_PORT,
  type EditorAgentStatus,
  FALLBACK_PORTS,
} from '../../src/editor-agent/switch.js';

const NO_OVERRIDES: AgentOverrides = { forcedOn: false, port: null };
const SYSTEM_PICK = 0;
const PICKED_PORT = 61234;
const NAMED_PORT = 60000;

/** A lifetime over a fake network where `taken` ports are in use, its settings file in memory. */
function lifetimeOver({
  saved = FIRST_AGENT_SETTINGS,
  overrides = NO_OVERRIDES,
  taken = new Set<number>(),
  broken = false,
  unwritable = { failing: false },
}: {
  saved?: EditorAgentSettings;
  overrides?: AgentOverrides;
  taken?: Set<number>;
  broken?: boolean;
  /** While `failing`, each write throws as a rename held by another program does. */
  unwritable?: { failing: boolean };
} = {}) {
  const writes: EditorAgentSettings[] = [];
  const log = { listening: new Set<number>(), stops: 0, reports: [] as LifetimeProblem[] };
  const lifetime = createEditorAgentLifetime({
    settings: {
      read: () => saved,
      write(next) {
        if (unwritable.failing) throw new Error('EPERM: operation not permitted, rename');
        writes.push(next);
      },
    },
    overrides,
    async listen(ports) {
      if (broken) throw new Error('no listing');
      const port = ports.find((each) => !taken.has(each) && !log.listening.has(each));
      if (port === undefined) throw new PortsTakenError(ports);
      const bound = port === SYSTEM_PICK ? PICKED_PORT : port;
      log.listening.add(bound);
      const listener: AgentListener = {
        port: bound,
        close: async () => {
          log.listening.delete(bound);
        },
      };
      return listener;
    },
    stopCalls: () => {
      log.stops += 1;
    },
    report: (problem) => {
      log.reports.push(problem);
    },
  });
  return { lifetime, writes, log };
}

describe('the editor agent lifetime', () => {
  it('stays off in the editor until switched on, then remembers the choice and the port', async () => {
    const { lifetime, writes, log } = lifetimeOver();
    expect(await lifetime.setEditorOpen(true)).toEqual({
      enabled: false,
      port: null,
      defaultPort: DEFAULT_AGENT_PORT,
    });
    expect(writes).toEqual([]);
    const seen: EditorAgentStatus[] = [];
    lifetime.subscribe((status) => seen.push(status));
    const on = await lifetime.setEnabled(true);
    expect(on).toEqual({ enabled: true, port: DEFAULT_AGENT_PORT, defaultPort: DEFAULT_AGENT_PORT });
    expect(seen).toEqual([on]);
    expect(writes.at(-1)).toEqual({ ...FIRST_AGENT_SETTINGS, enabled: true });
    expect(await lifetime.setEnabled(false)).toEqual({
      enabled: false,
      port: null,
      defaultPort: DEFAULT_AGENT_PORT,
    });
    expect(log.stops).toBe(1);
    expect(log.listening.size).toBe(0);
    expect(writes.at(-1)).toEqual(FIRST_AGENT_SETTINGS);
  });

  it('serves only while a map is open in the editor, remembered on across its leaving and coming back', async () => {
    const { lifetime, writes, log } = lifetimeOver({ saved: { ...FIRST_AGENT_SETTINGS, enabled: true } });
    expect(lifetime.status()).toEqual({ enabled: true, port: null, defaultPort: DEFAULT_AGENT_PORT });
    expect(log.listening.size).toBe(0);
    expect((await lifetime.setEditorOpen(true)).port).toBe(DEFAULT_AGENT_PORT);
    expect(await lifetime.setEditorOpen(false)).toEqual({
      enabled: true,
      port: null,
      defaultPort: DEFAULT_AGENT_PORT,
    });
    expect(log.listening.size).toBe(0);
    expect(log.stops).toBe(1);
    expect((await lifetime.setEditorOpen(true)).port).toBe(DEFAULT_AGENT_PORT);
    expect(writes).toEqual([]);
  });

  it('remembers a switch set outside the editor and starts nothing until a map opens', async () => {
    const { lifetime, writes, log } = lifetimeOver();
    expect((await lifetime.setEnabled(true)).port).toBeNull();
    expect(log.listening.size).toBe(0);
    expect(writes).toEqual([{ ...FIRST_AGENT_SETTINGS, enabled: true }]);
    await lifetime.setEnabled(false);
    expect((await lifetime.setEditorOpen(true)).port).toBeNull();
  });

  it('stops for good on close', async () => {
    const { lifetime, log } = lifetimeOver({ saved: { ...FIRST_AGENT_SETTINGS, enabled: true } });
    await lifetime.setEditorOpen(true);
    await lifetime.close();
    expect(log.listening.size).toBe(0);
    expect((await lifetime.setEnabled(true)).port).toBeNull();
    expect((await lifetime.setEditorOpen(true)).port).toBeNull();
  });

  it('falls back past a taken preferred port, says the address changed and prefers the new port next time', async () => {
    const taken = new Set([DEFAULT_AGENT_PORT]);
    const saved: EditorAgentSettings = {
      version: EDITOR_AGENT_SETTINGS_VERSION,
      enabled: true,
      port: DEFAULT_AGENT_PORT,
    };
    const first = lifetimeOver({ saved, taken });
    const moved = await first.lifetime.setEditorOpen(true);
    expect(moved).toEqual({ enabled: true, port: DEFAULT_AGENT_PORT + 1, defaultPort: DEFAULT_AGENT_PORT });
    const remembered = first.writes.at(-1) ?? FIRST_AGENT_SETTINGS;
    expect(remembered).toEqual({ ...saved, port: DEFAULT_AGENT_PORT + 1 });

    const next = lifetimeOver({ saved: remembered, taken });
    expect(await next.lifetime.setEditorOpen(true)).toEqual({
      enabled: true,
      port: DEFAULT_AGENT_PORT + 1,
      defaultPort: DEFAULT_AGENT_PORT + 1,
    });
    expect(next.writes).toEqual([]);
  });

  it('shows a start that failed, keeps the choice and tries again when switched on', async () => {
    const taken = new Set(Array.from({ length: FALLBACK_PORTS + 1 }, (_, at) => DEFAULT_AGENT_PORT + at));
    const { lifetime, log } = lifetimeOver({ saved: { ...FIRST_AGENT_SETTINGS, enabled: true }, taken });
    expect(await lifetime.setEditorOpen(true)).toEqual({
      enabled: true,
      port: null,
      defaultPort: DEFAULT_AGENT_PORT,
      failed: 'portsTaken',
    });
    expect(log.reports).toEqual(['notStarted']);
    // Leaving the editor clears the failure, and the next map tries again.
    expect((await lifetime.setEditorOpen(false)).failed).toBeUndefined();
    expect((await lifetime.setEditorOpen(true)).failed).toBe('portsTaken');
    taken.clear();
    expect(await lifetime.setEnabled(true)).toEqual({
      enabled: true,
      port: DEFAULT_AGENT_PORT,
      defaultPort: DEFAULT_AGENT_PORT,
    });
    const broken = lifetimeOver({ broken: true }).lifetime;
    await broken.setEditorOpen(true);
    expect((await broken.setEnabled(true)).failed).toBe('notStarted');
  });

  it('never writes what the environment forced: the switch and a named or picked port', async () => {
    const forced = lifetimeOver({ overrides: { forcedOn: true, port: SYSTEM_PICK } });
    expect(forced.lifetime.status()).toMatchObject({ enabled: true, port: null });
    expect(await forced.lifetime.setEditorOpen(true)).toEqual({
      enabled: true,
      port: PICKED_PORT,
      defaultPort: PICKED_PORT,
    });
    expect(forced.writes).toEqual([]);

    const named = lifetimeOver({ overrides: { forcedOn: false, port: NAMED_PORT } });
    await named.lifetime.setEditorOpen(true);
    expect((await named.lifetime.setEnabled(true)).port).toBe(NAMED_PORT);
    // The player's own choice is remembered; the port the environment named is not.
    expect(named.writes).toEqual([{ ...FIRST_AGENT_SETTINGS, enabled: true }]);
  });

  it('keeps the server and the status in step when the settings cannot be written, either way', async () => {
    const unwritable = { failing: true };
    const { lifetime, writes, log } = lifetimeOver({ unwritable });
    await lifetime.setEditorOpen(true);
    expect(await lifetime.setEnabled(true)).toEqual({
      enabled: true,
      port: DEFAULT_AGENT_PORT,
      defaultPort: DEFAULT_AGENT_PORT,
    });
    expect(log.listening).toEqual(new Set([DEFAULT_AGENT_PORT]));
    expect(await lifetime.setEnabled(false)).toEqual({
      enabled: false,
      port: null,
      defaultPort: DEFAULT_AGENT_PORT,
    });
    expect(log.listening.size).toBe(0);
    expect(log.stops).toBe(1);
    expect(writes).toEqual([]);
    expect(log.reports.every((problem) => problem === 'notRemembered')).toBe(true);
    // The choice not remembered is written by the next change that can write.
    unwritable.failing = false;
    await lifetime.setEnabled(true);
    expect(writes).toEqual([{ ...FIRST_AGENT_SETTINGS, enabled: true }]);
  });

  it('starts one server however quickly the player switches or the editor opens and closes', async () => {
    const { lifetime, log } = lifetimeOver();
    const steps = [
      lifetime.setEditorOpen(true),
      lifetime.setEnabled(true),
      lifetime.setEditorOpen(false),
      lifetime.setEditorOpen(true),
      lifetime.setEnabled(true),
      lifetime.setEnabled(true),
      lifetime.setEnabled(false),
      lifetime.setEnabled(true),
    ];
    const last = (await Promise.all(steps)).at(-1);
    expect(last?.port).toBe(DEFAULT_AGENT_PORT);
    expect(log.listening).toEqual(new Set([DEFAULT_AGENT_PORT]));
  });
});
