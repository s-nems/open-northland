// @vitest-environment jsdom
import type { Language } from '@open-northland/data';
import type { Locale } from '@open-northland/i18n';
import type { MissionStatus } from '@open-northland/sim';
import type { MissionPage, MissionReader } from '@open-northland/world/game/map/mission-brief';
import { missionReader } from '@open-northland/world/game/map/mission-brief';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createMissionTranslator,
  type MissionTranslator,
  RETRY_DELAYS_MS,
  type TextTranslator,
} from '../../src/map-translation/mission-translate.js';

const REPLIES: Readonly<Record<string, string>> = {
  'Zbuduj magazyn.': 'Baue ein Lagerhaus.',
  'Wybrzeże pełne przygód.': 'Eine Küste voller Abenteuer.',
  'Zdobądź zamek': 'Erobere die Burg',
};

/** A translator that answers from {@link REPLIES} (or echoes with the target), a turn later. */
function stubTranslator(): { translator: TextTranslator; asked: string[][]; failing: { on: boolean } } {
  const asked: string[][] = [];
  const failing = { on: false };
  return {
    asked,
    failing,
    translator: {
      translate: (texts, _from, to) => {
        asked.push([...texts]);
        if (failing.on) return Promise.reject(new Error('HTTP 503'));
        return Promise.resolve(texts.map((text) => REPLIES[text] ?? `${text} (${to})`));
      },
    },
  };
}

const PAGE: MissionPage = {
  title: '',
  blocks: [
    { kind: 'text', style: 'title', text: 'Zadanie' },
    { kind: 'blank', lines: 1 },
    { kind: 'text', style: 'body', text: 'Zbuduj magazyn.' },
  ],
  lang: 'pol',
};
const FALLBACK: MissionPage = {
  title: 'Wyspy',
  blocks: [{ kind: 'text', style: 'body', text: 'Wybrzeże pełne przygód.' }],
  lang: 'pol',
};
const POLISH_MAP: MissionReader = {
  page: (id) => (id === null ? FALLBACK : PAGE),
  goals: () => [],
  missionName: 'Wyspy',
};

const GOAL: MissionStatus = {
  index: 0,
  description: 300,
  visible: true,
  active: true,
  done: false,
  firstFiredTick: undefined,
  lastFiredTick: undefined,
  fireCount: 0,
};

/** Lets a queued flush and its answer land. */
const landed = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

function bridgeOf(
  translator: TextTranslator,
  options: { target?: () => Locale | null; language?: Language; onChange?: () => void } = {},
): MissionTranslator {
  return createMissionTranslator({
    target: options.target ?? (() => 'ger'),
    language: () => options.language ?? 'ger',
    translator,
    onChange: options.onChange ?? (() => undefined),
  });
}

describe('createMissionTranslator', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers the original first, then the translation, and names the prose language', async () => {
    vi.useFakeTimers();
    const { translator } = stubTranslator();
    const onChange = vi.fn();
    const bridge = bridgeOf(translator, { onChange });
    const reader = bridge.reader(POLISH_MAP);

    expect(reader.page(1).blocks).toEqual(PAGE.blocks);
    await landed();
    expect(onChange).toHaveBeenCalledOnce();

    const page = reader.page(1);
    expect(page.lang).toBe('pol');
    expect(page.proseLang).toBe('de');
    expect(page.blocks[2]).toEqual({ kind: 'text', style: 'body', text: 'Baue ein Lagerhaus.' });
    expect(reader.page(1)).toBe(page);
    bridge.dispose();
  });

  it("keeps the map's name as authored and does not order its description for it", async () => {
    vi.useFakeTimers();
    const { translator, asked } = stubTranslator();
    const bridge = bridgeOf(translator);
    const reader = bridge.reader(POLISH_MAP);

    expect(reader.missionName).toBe('Wyspy');
    await landed();
    expect(asked).toEqual([]);

    reader.page(null);
    await landed();
    const fallback = reader.page(null);
    expect(fallback.title).toBe('Wyspy');
    expect(fallback.blocks[0]).toMatchObject({ text: 'Eine Küste voller Abenteuer.' });
    bridge.dispose();
  });

  it("keeps the author's emphasis mark out of the engine and back on the goal", async () => {
    vi.useFakeTimers();
    const { translator, asked } = stubTranslator();
    const bridge = bridgeOf(translator);
    expect(bridge.text({ text: '@Zdobądź zamek', lang: 'pol' })).toBe('@Zdobądź zamek');
    await landed();
    expect(asked).toEqual([['Zdobądź zamek']]);
    expect(bridge.text({ text: '@Zdobądź zamek', lang: 'pol' })).toBe('@Erobere die Burg');
    bridge.dispose();
  });

  it('leaves alone what the reader reads: no target, their own language, their fallback', async () => {
    vi.useFakeTimers();
    const { translator, asked } = stubTranslator();
    const off = bridgeOf(translator, { target: () => null });
    expect(off.reader(POLISH_MAP).page(1)).toBe(PAGE);
    const german = bridgeOf(translator);
    expect(german.text({ text: 'Burg', lang: null })).toBe('Burg');
    // A Traditional Chinese reader reads Simplified by choice; English is nobody's choice.
    const chinese = bridgeOf(translator, { target: () => 'cht', language: 'cht' });
    expect(chinese.text({ text: '城堡', lang: 'chs' })).toBe('城堡');
    await landed();
    expect(asked).toEqual([]);
    chinese.text({ text: 'Castle', lang: 'eng' });
    await landed();
    expect(asked).toEqual([['Castle']]);
  });

  it("translates the reader's own language when another one is picked by name", async () => {
    vi.useFakeTimers();
    const { translator } = stubTranslator();
    const bridge = bridgeOf(translator, { target: () => 'ger', language: 'pol' });
    bridge.text({ text: 'Zdobądź zamek', lang: null });
    await landed();
    expect(bridge.text({ text: 'Zdobądź zamek', lang: null })).toBe('Erobere die Burg');
    bridge.dispose();
  });

  it('orders a text once, however often the views rebuild while its batch runs', async () => {
    vi.useFakeTimers();
    const { translator, asked } = stubTranslator();
    const bridge = bridgeOf(translator);
    bridge.text({ text: 'Zdobądź zamek', lang: 'pol' });
    await Promise.resolve();
    bridge.text({ text: 'Zdobądź zamek', lang: 'pol' });
    await landed();
    bridge.text({ text: 'Zdobądź zamek', lang: 'pol' });
    await landed();
    expect(asked).toEqual([['Zdobądź zamek']]);
    bridge.dispose();
  });

  it('keeps the original when the engine answers an empty text', async () => {
    vi.useFakeTimers();
    const bridge = bridgeOf({ translate: (texts) => Promise.resolve(texts.map(() => ' ')) });
    bridge.text({ text: 'Zdobądź zamek', lang: 'pol' });
    await landed();
    expect(bridge.text({ text: 'Zdobądź zamek', lang: 'pol' })).toBe('Zdobądź zamek');
    bridge.dispose();
  });

  it('says it is down after a failure and asks again by itself, without the connection changing', async () => {
    vi.useFakeTimers();
    const { translator, asked, failing } = stubTranslator();
    // The views re-read on every change, as a mounted screen does.
    const read = (): string => bridge.text({ text: 'Zdobądź zamek', lang: 'pol' });
    const bridge: MissionTranslator = bridgeOf(translator, { onChange: () => read() });
    failing.on = true;
    read();
    await landed();
    expect(bridge.unavailable()).toBe(true);
    expect(asked).toHaveLength(1);

    failing.on = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAYS_MS[0] ?? 0);
    expect(asked).toHaveLength(2);
    expect(bridge.unavailable()).toBe(false);
    expect(read()).toBe('Erobere die Burg');
    bridge.dispose();
  });

  it('gives up after its last delay, until the browser comes back online', async () => {
    vi.useFakeTimers();
    const { translator, asked, failing } = stubTranslator();
    const read = (): string => bridge.text({ text: 'Zdobądź zamek', lang: 'pol' });
    const bridge: MissionTranslator = bridgeOf(translator, { onChange: () => read() });
    failing.on = true;
    read();
    await landed();
    for (const delay of RETRY_DELAYS_MS) await vi.advanceTimersByTimeAsync(delay);
    expect(asked).toHaveLength(RETRY_DELAYS_MS.length + 1);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(asked).toHaveLength(RETRY_DELAYS_MS.length + 1);
    expect(bridge.unavailable()).toBe(true);

    failing.on = false;
    window.dispatchEvent(new Event('online'));
    await landed();
    expect(read()).toBe('Erobere die Burg');
    bridge.dispose();
  });

  it('counts the batches one dead engine rejects together as one failure', async () => {
    vi.useFakeTimers();
    const { translator, asked, failing } = stubTranslator();
    const onChange = vi.fn();
    const bridge = bridgeOf(translator, { onChange });
    failing.on = true;
    bridge.text({ text: 'Zdobądź zamek', lang: 'pol' });
    bridge.text({ text: 'Castle', lang: 'eng' });
    await landed();
    expect(asked).toHaveLength(2);
    expect(onChange).toHaveBeenCalledOnce();
    bridge.dispose();
  });

  it('ignores a failure for a target the reader already left', async () => {
    vi.useFakeTimers();
    const { translator, failing } = stubTranslator();
    let target: Locale | null = 'ger';
    const bridge = bridgeOf(translator, { target: () => target });
    failing.on = true;
    bridge.text({ text: 'Zdobądź zamek', lang: 'pol' });
    await Promise.resolve();
    target = null;
    bridge.retarget();
    await landed();
    expect(bridge.unavailable()).toBe(false);
    bridge.dispose();
  });

  it('follows a changed target at once and keeps each target its own answers', async () => {
    vi.useFakeTimers();
    const { translator, failing } = stubTranslator();
    let target: Locale | null = 'ger';
    const onChange = vi.fn();
    const bridge = bridgeOf(translator, { target: () => target, onChange });
    const reader = bridge.reader(POLISH_MAP);
    reader.page(1);
    await landed();
    expect(reader.page(1).blocks[2]).toMatchObject({ text: 'Baue ein Lagerhaus.' });

    failing.on = true;
    target = 'ita';
    bridge.retarget();
    expect(onChange).toHaveBeenCalledTimes(2);
    reader.page(1);
    await landed();
    expect(bridge.unavailable()).toBe(true);

    // A new choice is a fresh attempt, and the first target's answers are still there.
    failing.on = false;
    target = 'ger';
    bridge.retarget();
    expect(bridge.unavailable()).toBe(false);
    expect(reader.page(1).blocks[2]).toMatchObject({ text: 'Baue ein Lagerhaus.' });
    target = null;
    expect(reader.page(1)).toBe(PAGE);
    bridge.dispose();
  });

  it('re-reads the goals of a held clock when their translation lands', async () => {
    vi.useFakeTimers();
    const { translator } = stubTranslator();
    const bridge = bridgeOf(translator);
    const reader = bridge.reader(
      missionReader(
        { page: () => null, fallback: { title: 'Wyspy' }, skirmishGoal: null },
        { tick: () => 4, status: () => [GOAL], outcome: () => 'undecided' },
        (id) => (id === 300 ? bridge.text({ text: 'Zdobądź zamek', lang: 'pol' }) : undefined),
        bridge.version,
      ),
    );
    expect(reader.goals()[0]?.text).toBe('Zdobądź zamek');
    await landed();
    expect(reader.goals()[0]?.text).toBe('Erobere die Burg');
    bridge.dispose();
  });
});
