import { NEUTRAL_TINT } from '@open-northland/data';
import { type CellBox, type LightGrade, shownGrade } from '@open-northland/render/data';
import { type LandscapeEditView, TICKS_PER_SECOND } from '@open-northland/sim';
import { describe, expect, it, vi } from 'vitest';
import type { SessionHost } from '../../../src/session/index.js';
import {
  mountScriptTints,
  scriptLightKey,
  splitScriptTints,
  worldCanShowNight,
} from '../../../src/view/script/tints.js';

/** 40 minutes past daybreak: the cycle's long night. */
const NIGHT_TICK = 2400 * TICKS_PER_SECOND;
const NEUTRAL = NEUTRAL_TINT;
const DARK = 0x404040;
const TORCH = 0xc08040;
const WARM = 0xac9373;
const DIM = 0x606060;
/** Ten cells, none tinted. */
const untinted = (): Uint32Array => new Uint32Array(10).fill(NEUTRAL);

/** Seven dark cells (70%, a whole-map tint), one never tinted, two under a torch. */
const tints = Uint32Array.from([DARK, DARK, DARK, DARK, DARK, DARK, DARK, NEUTRAL, TORCH, TORCH]);

const rgbAt = (colors: Float32Array, node: number): number[] =>
  Array.from(colors.slice(node * 3, node * 3 + 3));

describe('splitScriptTints', () => {
  it('grades the scene with the dominant tint as written and softens a torch glow under its darkness', () => {
    const { table, colors } = splitScriptTints(tints);
    expect(table.scene).toEqual([0.5, 0.5, 0.5]);
    for (const node of [0, 6, 7]) expect(rgbAt(colors, node)).toEqual([1, 1, 1]);
    // (1.5, 1, 0.5) asked: a fifth of its excess over 1, not divided by the scene.
    expect(rgbAt(colors, 8).map((c) => Number(c.toFixed(3)))).toEqual([1.1, 1, 0.9]);
  });

  it('divides a dimming local tint by the scene as the scene light shows it', () => {
    const dimmed = Uint32Array.from([DARK, DARK, DARK, DARK, DARK, DARK, DARK, NEUTRAL, DIM, DIM]);
    const { colors } = splitScriptTints(dimmed);
    const shown = shownGrade([0.5, 0.5, 0.5], [1, 1, 1]);
    // 0x606060 asked: its 0.75 over the shown night's multiply, so the product is what the script asked.
    expect(rgbAt(colors, 8).map((c) => Number(c.toFixed(3)))).toEqual(
      shown.map((c) => Number((0.75 / c).toFixed(3))),
    );
  });

  it('treats a tint under the whole-map share, or a neutral one, as no scene tint', () => {
    const half = Uint32Array.from([DARK, DARK, DARK, DARK, DARK, NEUTRAL, NEUTRAL, NEUTRAL, TORCH, TORCH]);
    const split = splitScriptTints(half);
    expect(split.table.scene).toBeNull();
    expect(rgbAt(split.colors, 0)).toEqual([0.5, 0.5, 0.5]);
    expect(rgbAt(split.colors, 9)).toEqual([1.5, 1, 0.5]);
    const reset = new Uint32Array(10).fill(NEUTRAL);
    reset.set([TORCH, TORCH, TORCH], 7);
    expect(splitScriptTints(reset).table.scene).toBeNull();
  });

  it('passes a brightening tint through above 1 and reuses a fitting buffer', () => {
    const warm = new Uint32Array(10).fill(WARM);
    warm[9] = TORCH;
    const out = new Float32Array(30);
    const split = splitScriptTints(warm, out);
    const rounded = (values: number[]) => values.map((c) => Number(c.toFixed(3)));
    expect(rounded([...(split.table.scene ?? [])])).toEqual([1.344, 1.148, 0.898]);
    expect(rgbAt(split.colors, 0)).toEqual([1, 1, 1]);
    // A torch under it shows its own colour: its colour over the scene's (1, 1, 0.898) multiply.
    expect(rounded(rgbAt(split.colors, 9))).toEqual([1.5, 1, 0.557]);
    expect(split.colors).toBe(out);
  });

  it('holds a pinned colour as the whole-map tint', () => {
    const split = splitScriptTints(tints, undefined, () => WARM);
    expect(split.table.scene?.[0]).toBeGreaterThan(1);
    // 0x40 grey over the scene's (1, 1, 0.898) multiply.
    expect(rgbAt(split.colors, 0).map((c) => Number(c.toFixed(3)))).toEqual([0.5, 0.5, 0.557]);
  });

  it('darkens with a cycle of its own: local tints undivided on a neutral dominant', () => {
    const cells = Uint32Array.from([...new Array<number>(9).fill(NEUTRAL), DIM]);
    const split = splitScriptTints(cells, undefined, undefined, [0.5, 0.5, 0.5]);
    expect(split.table.scene).toEqual([0.5, 0.5, 0.5]);
    expect(rgbAt(split.colors, 9)).toEqual([0.75, 0.75, 0.75]);
  });

  it("lets a map's tint darken the cycle and never brighten it", () => {
    const cycle: LightGrade = [0.5, 0.5, 0.5];
    const dark = splitScriptTints(new Uint32Array(10).fill(DARK), undefined, undefined, cycle);
    expect(dark.table.scene).toEqual([0.25, 0.25, 0.25]);
    expect(rgbAt(dark.colors, 0)).toEqual([1, 1, 1]);
    const sun = splitScriptTints(new Uint32Array(10).fill(TORCH), undefined, undefined, cycle);
    expect(sun.table.scene).toEqual([0.5, 0.5, 0.25]);
  });

  it('holds daylight over the dominant colour, the ground included', () => {
    const split = splitScriptTints(tints, undefined, () => NEUTRAL);
    expect(split.table.scene).toBeNull();
    expect(rgbAt(split.colors, 0)).toEqual([1, 1, 1]);
  });
});

function tintingHost(answers: LandscapeEditView[]): Pick<SessionHost, 'missions' | 'landscapeEdits'> {
  return {
    missions: {
      missions: [
        { results: [{ opcode: 'SetVertexColor', point: { hx: 0, hy: 0 }, range: 900, amount: DARK }] },
      ],
    } as unknown as SessionHost['missions'],
    landscapeEdits: () => {
      const next = answers.shift();
      return next === undefined ? new Promise(() => undefined) : Promise.resolve(next);
    },
  };
}

/** The tints as one row of cells. */
const edits = (values: Uint32Array): LandscapeEditView => ({
  revision: 1,
  removed: [],
  added: [],
  tints: values,
  tintColumns: values.length,
});
const landed = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function surface() {
  return {
    lights: [] as (LightGrade | null)[],
    snaps: [] as boolean[],
    colors: [] as Float32Array[],
    boxes: [] as (CellBox | undefined)[],
    setSceneLight(target: LightGrade | null, snap = false) {
      this.lights.push(target === null ? null : [...target]);
      this.snaps.push(snap);
    },
    applyTerrainVertexColors(colors: Float32Array, within?: CellBox) {
      this.colors.push(colors.slice());
      this.boxes.push(within);
    },
  };
}

describe('mountScriptTints', () => {
  it('follows the script: the loaded state snaps, a step fades, and only the latest answer lands', async () => {
    const drawn = surface();
    const scriptTints = await mountScriptTints(
      tintingHost([edits(tints), edits(untinted()), edits(new Uint32Array(10).fill(WARM))]),
      drawn,
    );
    await landed();
    expect(drawn.lights).toEqual([[0.5, 0.5, 0.5]]);
    scriptTints.onEvents([{ kind: 'missionVertexColor' }, { kind: 'missionVertexColor' }]);
    scriptTints.onEvents([{ kind: 'missionVertexColor' }]);
    await landed();
    // One sync per batch of events, and of the two in flight only the later one lands.
    expect(drawn.lights).toHaveLength(2);
    expect(drawn.lights[1]?.[0]).toBeGreaterThan(1);
    expect(drawn.snaps).toEqual([true, false]);
    expect(drawn.colors).toHaveLength(2);
    scriptTints.dispose();
  });

  it('snaps the loaded state even when a first-tick write stales the first answer', async () => {
    const drawn = surface();
    const host = tintingHost([edits(untinted()), edits(tints)]);
    // The first answer is still in flight when the script's first write arrives.
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answers = host.landscapeEdits;
    host.landscapeEdits = () => {
      const answer = answers();
      return held.then(() => answer);
    };
    const scriptTints = await mountScriptTints(host, drawn);
    scriptTints.onEvents([{ kind: 'missionVertexColor' }]);
    release();
    await landed();
    expect(drawn.snaps).toEqual([true]);
    expect(drawn.lights).toEqual([[0.5, 0.5, 0.5]]);
    scriptTints.dispose();
  });

  describe('day and night', () => {
    const WHOLE_MAP = 900;
    const cycling = (tintState: Uint32Array) =>
      ({
        ...tintingHost([edits(tintState), edits(tintState), edits(tintState)]),
        missions: {
          missions: [
            {
              results: [
                { opcode: 'SetVertexColor', range: WHOLE_MAP, amount: DARK },
                { opcode: 'SetVertexColor', range: WHOLE_MAP, amount: WARM },
              ],
            },
          ],
        },
      }) as unknown as Parameters<typeof mountScriptTints>[0];

    it('holds a scripted cycle at daylight when the rule turns it off', async () => {
      const drawn = surface();
      const scriptTints = await mountScriptTints(cycling(tints), drawn, { dayNight: 'off' });
      await landed();
      expect(drawn.lights).toEqual([null]);
      scriptTints.dispose();
    });

    it("follows the player's setting live, over the map's own rule", async () => {
      const drawn = surface();
      const scriptTints = await mountScriptTints(cycling(tints), drawn, { dayNightShown: false });
      await landed();
      expect(drawn.lights).toEqual([null]);
      scriptTints.setDayNightShown(true);
      await landed();
      expect(drawn.lights[1]).toEqual([0.5, 0.5, 0.5]);
      scriptTints.dispose();
    });

    it("keeps a single dark write: a cave's mood is no cycle", async () => {
      const drawn = surface();
      const cave = tintingHost([edits(tints)]);
      const scriptTints = await mountScriptTints(cave, drawn, { dayNight: 'off' });
      await landed();
      expect(drawn.lights).toEqual([[0.5, 0.5, 0.5]]);
      scriptTints.dispose();
    });

    it("steps the game's own cycle on a map without one, and only on a step's change", async () => {
      const drawn = surface();
      const clear = untinted();
      const host = { missions: undefined, landscapeEdits: () => Promise.resolve(edits(clear)) };
      const scriptTints = await mountScriptTints(host, drawn, { dayNight: 'on' });
      await landed();
      expect(drawn.lights).toEqual([null]);
      scriptTints.frame(1);
      await landed();
      expect(drawn.lights).toHaveLength(1);
      scriptTints.frame(NIGHT_TICK);
      await landed();
      expect(drawn.lights).toHaveLength(2);
      expect(drawn.lights[1]).not.toBeNull();
      scriptTints.dispose();
    });

    it("darkens the game's cycle with a map's own whole-map tint", async () => {
      const drawn = surface();
      const host = { missions: undefined, landscapeEdits: () => Promise.resolve(edits(tints)) };
      const scriptTints = await mountScriptTints(host, drawn, { dayNight: 'on', tick: NIGHT_TICK });
      await landed();
      // The cycle's night, 0x484848 (0.5625), under the map's 0x404040 (0.5).
      expect(drawn.lights).toEqual([[0.28125, 0.28125, 0.28125]]);
      scriptTints.dispose();
    });

    it('holds a pinned tint over the rule and the cycle', async () => {
      const drawn = surface();
      const scriptTints = await mountScriptTints(cycling(tints), drawn, {
        pinnedTint: DIM,
        dayNight: 'off',
      });
      await landed();
      expect(drawn.lights).toEqual([[0.75, 0.75, 0.75]]);
      scriptTints.dispose();
      const own = surface();
      const clear = { missions: undefined, landscapeEdits: () => Promise.resolve(edits(untinted())) };
      const pinned = await mountScriptTints(clear, own, {
        pinnedTint: DIM,
        dayNight: 'on',
        tick: NIGHT_TICK,
      });
      await landed();
      expect(own.lights).toEqual([[0.75, 0.75, 0.75]]);
      pinned.dispose();
    });

    const raining = (opcodes: readonly number[]) =>
      ({
        ...tintingHost([edits(tints), edits(tints), edits(tints)]),
        missions: {
          missions: [
            {
              results: [
                { opcode: 'SetWeather' },
                ...opcodes.map((amount) => ({ opcode: 'SetVertexColor', range: WHOLE_MAP, amount })),
              ],
            },
          ],
        },
      }) as unknown as Parameters<typeof mountScriptTints>[0];

    it("clears a script's weather tint with the weather, live", async () => {
      const drawn = surface();
      const scriptTints = await mountScriptTints(raining([NEUTRAL, DARK]), drawn, { weatherShown: false });
      await landed();
      expect(drawn.lights).toEqual([null]);
      scriptTints.setWeatherShown(true);
      await landed();
      expect(drawn.lights[1]).toEqual([0.5, 0.5, 0.5]);
      scriptTints.dispose();
    });

    it("keeps a colour written once when the weather is off: that is the map's look", async () => {
      const drawn = surface();
      const scriptTints = await mountScriptTints(raining([DARK]), drawn, { weatherShown: false });
      await landed();
      expect(drawn.lights).toEqual([[0.5, 0.5, 0.5]]);
      scriptTints.dispose();
    });
  });

  it('grades a map its author tinted even when its script never writes a tint', async () => {
    const drawn = surface();
    const landscapeEdits = vi.fn(() => Promise.resolve(edits(tints)));
    const scriptTints = await mountScriptTints({ missions: undefined, landscapeEdits }, drawn);
    await landed();
    expect(drawn.lights).toEqual([[0.5, 0.5, 0.5]]);
    expect(drawn.snaps).toEqual([true]);
    scriptTints.dispose();
  });

  describe('a changed box of cells', () => {
    /** A map of two rows of five cells whose tints the host answers live. */
    const live = (lane: Uint32Array) => ({
      missions: undefined,
      landscapeEdits: () => Promise.resolve({ ...edits(lane), tintColumns: 5 }),
    });
    const mounted = async (lane: Uint32Array) => {
      const drawn = surface();
      const scriptTints = await mountScriptTints(live(lane), drawn);
      await landed();
      return { drawn, scriptTints };
    };

    it('redraws only the box, as a load of the changed tints draws them', async () => {
      const lane = tints.slice();
      const { drawn, scriptTints } = await mounted(lane);
      lane[8] = WARM;
      scriptTints.cellsChanged(lane, { minCol: 3, maxCol: 3, minRow: 1, maxRow: 1 });
      expect(drawn.boxes.at(-1)).toEqual({ minCol: 3, maxCol: 3, minRow: 1, maxRow: 1 });
      expect(drawn.lights).toHaveLength(1);
      const loaded = await mounted(lane.slice());
      expect(drawn.colors.at(-1)).toEqual(loaded.drawn.colors.at(-1));
      scriptTints.dispose();
    });

    it('draws the map again when the change moves the whole-map tint', async () => {
      const lane = tints.slice();
      const { drawn, scriptTints } = await mounted(lane);
      lane.fill(NEUTRAL, 0, 2);
      scriptTints.cellsChanged(lane, { minCol: 0, maxCol: 1, minRow: 0, maxRow: 0 });
      await landed();
      // Five dark cells of ten are no whole-map tint: the scene goes back to daylight.
      expect(drawn.lights).toEqual([[0.5, 0.5, 0.5], null]);
      expect(drawn.boxes.at(-1)).toBeUndefined();
      scriptTints.dispose();
    });

    it('returns to daylight when the last whole-map tint is erased, and shows a later one', async () => {
      const lane = tints.slice();
      const { drawn, scriptTints } = await mounted(lane);
      lane.fill(NEUTRAL);
      scriptTints.cellsChanged(lane, { minCol: 0, maxCol: 4, minRow: 0, maxRow: 1 });
      await landed();
      lane.fill(DARK);
      scriptTints.cellsChanged(lane, { minCol: 0, maxCol: 4, minRow: 0, maxRow: 1 });
      await landed();
      expect(drawn.lights).toEqual([[0.5, 0.5, 0.5], null, [0.5, 0.5, 0.5]]);
      scriptTints.dispose();
    });

    it('shows the first tint of a map that had none', async () => {
      const lane = untinted();
      const { drawn, scriptTints } = await mounted(lane);
      expect(drawn.colors).toHaveLength(0);
      lane[0] = TORCH;
      scriptTints.cellsChanged(lane, { minCol: 0, maxCol: 0, minRow: 0, maxRow: 0 });
      await landed();
      expect(rgbAt(drawn.colors.at(-1) ?? new Float32Array(0), 0)).toEqual(
        rgbAt(splitScriptTints(lane).colors, 0),
      );
      scriptTints.dispose();
    });
  });

  describe('relit by new scripts', () => {
    const WHOLE_MAP = 900;
    const lit = (amounts: readonly number[]) =>
      ({
        missions: {
          missions: [
            { results: amounts.map((amount) => ({ opcode: 'SetVertexColor', range: WHOLE_MAP, amount })) },
          ],
        },
        landscapeEdits: () => Promise.resolve(edits(tints)),
      }) as unknown as Parameters<typeof mountScriptTints>[0];

    it('draws no cell again for scripts that light every colour as before', async () => {
      const drawn = surface();
      const scriptTints = await mountScriptTints(lit([DARK]), drawn);
      await landed();
      scriptTints.relight(lit([DARK, DIM]));
      await landed();
      expect(drawn.colors).toHaveLength(1);
      expect(drawn.lights).toEqual([
        [0.5, 0.5, 0.5],
        [0.5, 0.5, 0.5],
      ]);
      expect(drawn.snaps).toEqual([true, true]);
      scriptTints.dispose();
    });

    it('draws the map as a mount of the new scripts would when their light moves a colour', async () => {
      const drawn = surface();
      const scriptTints = await mountScriptTints(lit([DARK]), drawn, { dayNight: 'off' });
      await landed();
      // Two whole-map writes are a cycle of the map's own, which the rule holds at daylight.
      scriptTints.relight(lit([DARK, WARM]));
      await landed();
      const fresh = surface();
      const mounted = await mountScriptTints(lit([DARK, WARM]), fresh, { dayNight: 'off' });
      await landed();
      expect(drawn.lights.at(-1)).toEqual(fresh.lights.at(-1));
      expect(drawn.colors).toHaveLength(2);
      expect(drawn.colors.at(-1)).toEqual(fresh.colors.at(-1));
      expect(drawn.colors.at(-1)).not.toEqual(drawn.colors[0]);
      scriptTints.dispose();
      mounted.dispose();
    });
  });

  it('draws nothing for a map that neither its author nor its script tints', async () => {
    const drawn = surface();
    const landscapeEdits = vi.fn(() => Promise.resolve(edits(untinted())));
    const scriptTints = await mountScriptTints({ missions: undefined, landscapeEdits }, drawn);
    await landed();
    scriptTints.onEvents([{ kind: 'missionVertexColor' }]);
    await landed();
    expect(landscapeEdits).toHaveBeenCalledTimes(1);
    expect(drawn.lights).toEqual([]);
  });
});

describe('worldCanShowNight', () => {
  const WHOLE_MAP = 900;
  const LOCAL = 3;
  const scripted = (tintState: Uint32Array, writes: readonly [range: number, colour: number][]) => ({
    missions: {
      missions: [{ results: writes.map(([range, amount]) => ({ opcode: 'SetVertexColor', range, amount })) }],
    } as unknown as SessionHost['missions'],
    landscapeEdits: () => Promise.resolve(edits(tintState)),
  });
  const clear = untinted();
  const warm = new Uint32Array(10).fill(WARM);

  it('answers whether a tint the world can take lights the lamps, where the lit mask draws', async () => {
    const cases: [string, ReturnType<typeof scripted>, Parameters<typeof worldCanShowNight>[1], boolean][] = [
      ['a plain map under its own rule', scripted(clear, []), {}, false],
      ["the game's own cycle", scripted(clear, []), { dayNight: 'on' }, true],
      ["a cave's static dark, whatever the rule", scripted(tints, []), { dayNight: 'off' }, true],
      ['a whole-map sun and nothing darker', scripted(warm, []), {}, false],
      ['a local dark write that may grow', scripted(clear, [[LOCAL, DIM]]), {}, true],
      [
        'a scripted cycle under its own rule',
        scripted(clear, [
          [WHOLE_MAP, DARK],
          [WHOLE_MAP, WARM],
        ]),
        {},
        true,
      ],
      [
        'a scripted cycle the match turned off',
        scripted(tints, [
          [WHOLE_MAP, DARK],
          [WHOLE_MAP, WARM],
        ]),
        { dayNight: 'off' },
        false,
      ],
      ['a pinned dim tint', scripted(clear, []), { pinnedTint: DIM }, true],
      ['a pinned neutral tint over a dark map', scripted(tints, []), { pinnedTint: NEUTRAL }, false],
      ['a dark map with day and night turned off', scripted(tints, []), { dayNightShown: false }, false],
    ];
    const answers = await Promise.all(cases.map(([, host, options]) => worldCanShowNight(host, options)));
    expect(cases.map(([name], index) => [name, answers[index]])).toEqual(
      cases.map(([name, , , expected]) => [name, expected]),
    );
  });

  it('counts a rule that darkens the world, not one that only lifts its darkness or a map without tints', async () => {
    const darkening = (darknessPct: number) => ({
      ...scripted(clear, []),
      missions: {
        missions: [{ results: [{ opcode: 'SetDarkness', darknessPct }] }],
      } as unknown as SessionHost['missions'],
    });
    expect(await worldCanShowNight(darkening(60), {})).toBe(true);
    expect(await worldCanShowNight(darkening(0), {})).toBe(false);
    expect(await worldCanShowNight(scripted(clear, []), {})).toBe(false);
  });
});

describe('scriptLightKey', () => {
  const lit = (results: readonly object[]) => ({
    missions: { missions: [{ results }] } as unknown as SessionHost['missions'],
  });
  const write = (amount: number) => ({ opcode: 'SetVertexColor', range: 900, amount });

  it('tells scripts apart by their tint writes and their weather, not by their other rules', () => {
    const plain = scriptLightKey(lit([write(DARK)]));
    expect(scriptLightKey(lit([write(DARK), { opcode: 'SetDarkness', darknessPct: 0 }]))).toBe(plain);
    expect(scriptLightKey(lit([write(DIM)]))).not.toBe(plain);
    expect(scriptLightKey(lit([write(DARK), { opcode: 'SetWeather' }]))).not.toBe(plain);
  });
});
