// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaptureContext } from '../../../../src/diag/capture/context.js';
import type { Thaw } from '../../../../src/diag/capture/watchdog/protocol.js';
import type { Problem } from '../../../../src/diag/report/problem.js';
import type { DesktopFault, DesktopFaults } from '../../../../src/view/platform/desktop-faults.js';

/** Past the watchdog's 8 s threshold, short of a stuck boot's. */
const FREEZE_MS = 20_000;
/** Past the wait the watchdog gives the shell to note the hang. */
const SHELL_SETTLE_MS = 3000;
const HANG_ID = 'a'.repeat(32);

const IN_GAME: CaptureContext = {
  entry: 'map',
  search: '?map=x',
  worldId: 'x',
  tick: 4,
  inGame: true,
  booting: false,
};

/** The watchdog worker the subject starts: the test posts its thaw. */
class FakeWorker {
  static last: FakeWorker | null = null;
  private listener: ((event: MessageEvent<Thaw>) => void) | null = null;
  constructor() {
    FakeWorker.last = this;
  }
  addEventListener(type: string, listener: (event: MessageEvent<Thaw>) => void): void {
    if (type === 'message') this.listener = listener;
  }
  postMessage(): void {}
  thaw(thaw: Thaw): void {
    this.listener?.(new MessageEvent('message', { data: thaw }));
  }
}

vi.resetModules();
const { openWatchdog } = await import('../../../../src/diag/capture/watchdog/watchdog.js');
const { setProblemSink } = await import('../../../../src/diag/report/problem.js');

const problems: Problem[] = [];
setProblemSink((problem) => problems.push(problem));

function shellWith(pending: readonly DesktopFault[]): DesktopFaults {
  return {
    pending: () => Promise.resolve(pending),
    clear: () => Promise.resolve(),
    versions: () => Promise.resolve({}),
    previousRun: () => Promise.resolve(null),
  };
}

async function thawAfterFreeze(): Promise<void> {
  openWatchdog('0'.repeat(32));
  const frozenAt = Date.now() - FREEZE_MS;
  FakeWorker.last?.thaw({
    kind: 'thawed',
    freezeMs: FREEZE_MS,
    frozenAt,
    context: IN_GAME,
    afterWake: false,
  });
  await vi.advanceTimersByTimeAsync(SHELL_SETTLE_MS);
}

describe('a freeze the page came back from', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    problems.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, 'desktop');
  });

  it('is not reported in a browser', async () => {
    await thawAfterFreeze();
    expect(problems).toEqual([]);
  });

  it('is not reported on the desktop when the shell saw no hang', async () => {
    Object.assign(window, { desktop: { faults: shellWith([]) } });
    await thawAfterFreeze();
    expect(problems).toEqual([]);
  });

  it("reports the desktop shell's record of the hang, which carries its stack", async () => {
    const hang: DesktopFault = {
      id: HANG_ID,
      trigger: 'renderer-unresponsive',
      at: new Date(Date.now() - FREEZE_MS / 2).toISOString(),
      reason: 'unresponsive',
      exitCode: null,
      durationMs: FREEZE_MS / 2,
      stack: 'at frame (app.js:1:1)',
      url: null,
      gpuStatus: null,
    };
    Object.assign(window, { desktop: { faults: shellWith([hang]) } });
    await thawAfterFreeze();
    expect(problems.map((problem) => problem.trigger)).toEqual(['renderer-unresponsive']);
  });
});
