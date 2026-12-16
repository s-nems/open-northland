// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaptureContext } from '../../../src/diag/capture/context.js';
import { MARKER_STALE_MS } from '../../../src/diag/capture/marker-verdict.js';
import type { FreezeRecord } from '../../../src/diag/capture/watchdog/freeze-records.js';
import { BOOT_FREEZE_REPORT_MS, FREEZE_REPORT_MS } from '../../../src/diag/capture/watchdog/freeze-watch.js';
import type { Problem } from '../../../src/diag/report/problem.js';
import type { DesktopFault, DesktopFaults } from '../../../src/view/platform/desktop-faults.js';

const store = vi.hoisted(() => ({
  records: [] as unknown[],
  deleted: [] as string[],
  renderer: null as string | null,
}));
vi.mock('../../../src/view/graphics/hardware.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/view/graphics/hardware.js')>()),
  detectedWebglRenderer: () => store.renderer,
}));
vi.mock('../../../src/diag/capture/watchdog/freeze-records.js', () => ({
  readFreezeRecords: () => Promise.resolve(store.records),
  deleteFreezeRecords: (ids: readonly string[]) => {
    store.deleted.push(...ids);
    return Promise.resolve();
  },
}));

// Test files share one module registry, so the fakes above only reach the subject when it is imported
// into a registry cleared of the real modules; its marker store and problem sink come from that graph.
vi.resetModules();
const { reportPreviousSessions } = await import('../../../src/diag/capture/previous-sessions.js');
const { markerKept, writeMarker } = await import('../../../src/diag/capture/session-marker.js');
const { setProblemSink } = await import('../../../src/diag/report/problem.js');

const NOW = 10_000_000;
const LONG_AGO = NOW - 100 * MARKER_STALE_MS;
const OWN = { id: '0'.repeat(32), startedAt: NOW - 1000 };
const BOOTING: CaptureContext = {
  entry: 'map',
  search: '?map=x',
  worldId: null,
  tick: null,
  inGame: false,
  booting: true,
};

function bootFreeze(id: string, lastedMs: number): FreezeRecord {
  return { id, tabId: id, frozenAt: LONG_AGO, seenAt: LONG_AGO + lastedMs, context: BOOTING };
}

function shellFault(id: string, trigger: DesktopFault['trigger'], atMs: number): DesktopFault {
  return {
    id,
    trigger,
    at: new Date(atMs).toISOString(),
    reason: trigger,
    exitCode: null,
    durationMs: null,
    stack: null,
    url: null,
    gpuStatus: null,
  };
}

const hang = (id: string, atMs: number): DesktopFault => shellFault(id, 'renderer-unresponsive', atMs);

function shellWith(pending: readonly DesktopFault[], cleared: string[] = []): void {
  const faults: DesktopFaults = {
    pending: () => Promise.resolve(pending),
    clear: (ids) => {
      cleared.push(...ids);
      return Promise.resolve();
    },
    versions: () => Promise.resolve({}),
  };
  Object.defineProperty(window, 'desktop', { value: { faults }, configurable: true });
}

let problems: Problem[];

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  problems = [];
  setProblemSink((problem) => problems.push(problem));
  store.records = [];
  store.deleted = [];
  store.renderer = null;
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'desktop');
});

describe('reportPreviousSessions', () => {
  it('reports a boot closed while frozen only once it froze for long, for as long as it froze', async () => {
    const short = bootFreeze('a'.repeat(32), BOOT_FREEZE_REPORT_MS / 4);
    const stuck = bootFreeze('b'.repeat(32), BOOT_FREEZE_REPORT_MS + 5000);
    store.records = [short, stuck];
    await reportPreviousSessions(OWN, null);
    expect(problems.map((problem) => [problem.earlier?.id, problem.facts?.freezeMs])).toEqual([
      [stuck.id, BOOT_FREEZE_REPORT_MS + 5000],
    ]);
    expect(store.deleted.sort()).toEqual([short.id, stuck.id]);
  });

  it('forgets a game freeze on a software renderer unless it lasted as long as a stuck boot', async () => {
    store.renderer = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)';
    const playing = { ...BOOTING, inGame: true, booting: false };
    const baked = { ...bootFreeze('7'.repeat(32), 2 * FREEZE_REPORT_MS), context: playing };
    const stuck = { ...bootFreeze('8'.repeat(32), BOOT_FREEZE_REPORT_MS + 5000), context: playing };
    store.records = [baked, stuck];
    await reportPreviousSessions(OWN, null);
    expect(problems.map((problem) => problem.earlier?.id)).toEqual([stuck.id]);
    expect(store.deleted.sort()).toEqual([baked.id, stuck.id]);
  });

  it('forgets a game that ended without a fault, after or in a short boot freeze, with its marker', async () => {
    const played = bootFreeze('5'.repeat(32), BOOT_FREEZE_REPORT_MS / 4);
    const booted = bootFreeze('6'.repeat(32), BOOT_FREEZE_REPORT_MS / 4);
    const frozen = bootFreeze('4'.repeat(32), BOOT_FREEZE_REPORT_MS / 4);
    store.records = [played, booted, frozen];
    const marker = { startedAt: LONG_AGO - 1000, beatAt: LONG_AGO + 30_000, visible: true };
    const inGame = { ...BOOTING, inGame: true };
    writeMarker({ id: played.id, ...marker, context: { ...inGame, booting: false } });
    writeMarker({ id: booted.id, ...marker, context: BOOTING });
    // Its last beat came before the freeze: the page was closed frozen, as a slow load is.
    writeMarker({ id: frozen.id, ...marker, beatAt: frozen.frozenAt, context: inGame });
    await reportPreviousSessions(OWN, null);
    expect(problems).toEqual([]);
    expect(store.deleted.sort()).toEqual([frozen.id, played.id, booted.id].sort());
    expect([played, booted, frozen].some((record) => markerKept(record.id))).toBe(false);
  });

  it("forgets the shell's hang of a short boot freeze, and leaves this page's own hang to it", async () => {
    const freeze = bootFreeze('c'.repeat(32), BOOT_FREEZE_REPORT_MS / 4);
    store.records = [freeze];
    writeMarker({
      id: freeze.id,
      startedAt: LONG_AGO - 1000,
      beatAt: LONG_AGO,
      visible: true,
      context: BOOTING,
    });
    const theirs = hang('d'.repeat(32), LONG_AGO + 1000);
    const ours = hang('e'.repeat(32), OWN.startedAt + 1);
    const cleared: string[] = [];
    shellWith([theirs, ours], cleared);
    await reportPreviousSessions(OWN, null);
    expect(problems).toEqual([]);
    expect(cleared).toEqual([theirs.id]);
  });

  it("tells the shell's faults of a previous session from those of this page", async () => {
    const before = shellFault('f'.repeat(32), 'error', OWN.startedAt - 1);
    const since = shellFault('1'.repeat(32), 'gpu-gone', OWN.startedAt + 1);
    shellWith([before, since]);
    await reportPreviousSessions(OWN, null);
    expect(problems.map((problem) => [problem.trigger, problem.earlier?.previousSession])).toEqual([
      ['error', true],
      ['gpu-gone', false],
    ]);
  });

  it("keeps a fault of a page just closed frozen for the later sweep, which reports it with that page's log", async () => {
    const tab = '2'.repeat(32);
    const frozenAt = OWN.startedAt - 2 * FREEZE_REPORT_MS;
    const playing = { ...BOOTING, inGame: true, booting: false };
    const freeze: FreezeRecord = {
      id: '3'.repeat(32),
      tabId: tab,
      frozenAt,
      seenAt: OWN.startedAt - 1000,
      context: playing,
    };
    store.records = [freeze];
    writeMarker({ id: tab, startedAt: LONG_AGO, beatAt: frozenAt, visible: true, context: playing });
    const gpu = shellFault('9'.repeat(32), 'gpu-gone', frozenAt - 200);
    shellWith([gpu]);
    await reportPreviousSessions(OWN, null);
    expect(problems).toEqual([]);

    vi.spyOn(Date, 'now').mockReturnValue(NOW + MARKER_STALE_MS + 5000);
    await reportPreviousSessions(OWN, null);
    expect(
      problems.map((problem) => [problem.trigger, problem.facts?.freezeMs, problem.earlier?.route?.entry]),
    ).toEqual([['gpu-gone', freeze.seenAt - freeze.frozenAt, 'map']]);
  });

  it('tells whether a page the shell saw hang was visible, how long it ran and when it last beat', async () => {
    const tab = '4'.repeat(32);
    const playing = { ...BOOTING, inGame: true, booting: false };
    const beatAt = LONG_AGO;
    const silentMs = MARKER_STALE_MS - 1000;
    writeMarker({ id: tab, startedAt: beatAt - 1000, beatAt, visible: false, context: playing });
    shellWith([hang('5'.repeat(32), beatAt + silentMs)]);
    await reportPreviousSessions(OWN, null);
    expect(
      problems.map((problem) => [
        problem.trigger,
        problem.facts?.visible,
        problem.facts?.pageUptimeMs,
        problem.facts?.lastBeatBeforeFaultMs,
      ]),
    ).toEqual([['renderer-unresponsive', false, silentMs + 1000, silentMs]]);
  });

  it('reports a page the player ended from outside as the freeze it was ended in, or not at all', async () => {
    const killed = (id: string, atMs: number): DesktopFault => ({
      ...shellFault(id, 'renderer-gone', atMs),
      reason: 'killed',
      exitCode: 1,
    });
    const playing = { ...BOOTING, inGame: true, booting: false };
    const quiet = '6'.repeat(32);
    writeMarker({ id: quiet, startedAt: LONG_AGO - 1000, beatAt: LONG_AGO, visible: true, context: playing });
    const frozen: FreezeRecord = {
      id: '7'.repeat(32),
      tabId: '8'.repeat(32),
      frozenAt: LONG_AGO + 2000,
      seenAt: LONG_AGO + 2000 + 2 * BOOT_FREEZE_REPORT_MS,
      context: playing,
    };
    store.records = [frozen];
    writeMarker({
      id: frozen.tabId,
      startedAt: LONG_AGO,
      beatAt: frozen.frozenAt,
      visible: true,
      context: playing,
    });
    const restart: DesktopFault = {
      ...shellFault('9'.repeat(32), 'gpu-gone', LONG_AGO),
      reason: 'crashed',
      exitCode: 34,
    };
    const ended = [killed('a'.repeat(32), LONG_AGO + 1000), killed('b'.repeat(32), frozen.seenAt), restart];
    const cleared: string[] = [];
    shellWith(ended, cleared);
    await reportPreviousSessions(OWN, null);
    expect(
      problems.map((problem) => [problem.trigger, problem.earlier?.id, problem.facts?.pageUptimeMs]),
    ).toEqual([['main-freeze', frozen.id, frozen.frozenAt - LONG_AGO]]);
    expect(cleared.sort()).toEqual(ended.map((fault) => fault.id).sort());
  });
});
