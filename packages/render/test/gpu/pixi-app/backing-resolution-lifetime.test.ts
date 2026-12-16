import { afterAll, afterEach, expect, it, vi } from 'vitest';

const mocks = { init: vi.fn(), resize: vi.fn(), destroys: [] as Array<{ destroy(): void }> };
class FakeApplication {
  renderer = {
    resolution: 1,
    resize: mocks.resize,
    runners: { destroy: { add: (hook: { destroy(): void }) => mocks.destroys.push(hook) } },
    renderPipes: { renderGroup: { execute: () => undefined } },
    gc: { now: 0 },
  };
  async init() {
    mocks.init();
  }
}

function canvasWith(lost: boolean): HTMLCanvasElement {
  return { getContext: () => ({ isContextLost: () => lost }) } as unknown as HTMLCanvasElement;
}

// Test files share one module registry, so a module evaluated against a fake `pixi.js` would reach
// later files. Only `Application` is faked, over the real module, and the registry is cleared on both
// sides of this file so the subject and the modules it loads see the fake here and nowhere else.
vi.doMock('pixi.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pixi.js')>()),
  Application: FakeApplication,
}));
vi.resetModules();
const { createWindowPixiApp } = await import('../../../src/gpu/pixi-app/pixi-app.js');
afterAll(() => {
  vi.doUnmock('pixi.js');
  vi.resetModules();
});

afterEach(() => vi.unstubAllGlobals());
it('releases resize and DPR listeners when the renderer is destroyed', async () => {
  const media = new EventTarget();
  const win = Object.assign(new EventTarget(), {
    innerWidth: 800,
    innerHeight: 600,
    devicePixelRatio: 2,
    matchMedia: vi.fn(() => media),
  });
  vi.stubGlobal('window', win);
  await createWindowPixiApp(canvasWith(false));
  win.dispatchEvent(new Event('resize'));
  expect(mocks.resize).toHaveBeenCalledOnce();
  for (const hook of mocks.destroys) hook.destroy();
  win.dispatchEvent(new Event('resize'));
  media.dispatchEvent(new Event('change'));
  expect(mocks.resize).toHaveBeenCalledOnce();
  expect(win.matchMedia).toHaveBeenCalledOnce();
});

it('refuses a canvas whose context is lost, on which the Pixi shader probe never ends', async () => {
  mocks.init.mockClear();
  vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600, devicePixelRatio: 1 });
  await expect(createWindowPixiApp(canvasWith(true))).rejects.toThrow('lost its WebGL context');
  expect(mocks.init).not.toHaveBeenCalled();
});
