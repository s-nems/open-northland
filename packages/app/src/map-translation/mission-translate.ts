import type { LocalizedMapString } from '@open-northland/content/map/strings';
import { type HypertextBlock, isLanguage, type MapTextLanguage } from '@open-northland/data';
import { bcp47Tag, type Locale } from '@open-northland/i18n';
import {
  GOAL_EMPHASIS_MARK,
  type MissionPage,
  type MissionReader,
} from '@open-northland/world/game/map/mission-brief';
import { readsForeign, translateRoute } from './pairs.js';

/**
 * The bridge between a map's own texts and the device translator: pages, goals and descriptions in
 * a language the reader does not read are translated once each. A read answers the original until
 * its translation lands, so no view waits on the engine. Names stay as authored (tribes, seats, the
 * map's name): the engine reads them badly.
 */

/** The device translator the bridge works through; the engine answers this shape. */
export interface TextTranslator {
  translate(texts: readonly string[], from: MapTextLanguage, to: MapTextLanguage): Promise<readonly string[]>;
}

export interface MissionTranslatorDeps {
  /** The language the texts translate into, read again on every text; null keeps them as authored. */
  readonly target: () => Locale | null;
  /** The language a text without one of its own is written in: the reader's. */
  readonly language: () => Locale;
  readonly translator: TextTranslator;
  /** Called when translations landed or the bridge's state changed, so the open views rebuild. */
  readonly onChange: () => void;
}

export interface MissionTranslator {
  /** Bumped whenever a read may answer differently; views join it into their rebuild keys. */
  version(): number;
  /** Whether the last batch failed and its texts read as authored; a retry is waiting or given up. */
  unavailable(): boolean;
  /** Re-reads the target now, so a changed choice bumps the version before the next text is read. */
  retarget(): void;
  /** Wraps the world's mission reader: its pages come out translated. */
  reader(reader: MissionReader): MissionReader;
  /** One localized map text, translated when it reads as foreign. */
  text(found: LocalizedMapString): string;
  /** Stops listening and retrying; nothing queues afterwards. */
  dispose(): void;
}

/**
 * How long after a failed batch the bridge asks again, one entry per attempt. After the last one
 * it waits for the browser's `online` event or a change of target.
 */
export const RETRY_DELAYS_MS: readonly number[] = [5_000, 30_000, 120_000];

const textOfBlock = (block: HypertextBlock): string | null => (block.kind === 'text' ? block.text : null);

/** A text's cache key; the target is part of it, so each target keeps its own answers. */
const keyOf = (to: Locale, from: MapTextLanguage, text: string): string => `${to}:${from}:${text}`;

export function createMissionTranslator(deps: MissionTranslatorDeps): MissionTranslator {
  /** Translations that landed, by {@link keyOf}. */
  const done = new Map<string, string>();
  /** Texts waiting for the next flush, by cache key. */
  const queued = new Map<string, { readonly from: MapTextLanguage; readonly text: string }>();
  /** Cache keys with the translator now; a rebuild while their batch runs must not order them again. */
  const inflight = new Set<string>();
  /** What a target change drops: a reader's derived pages answer one target. */
  const drops: (() => void)[] = [];
  let unavailable = false;
  /** Failed batches since the last answer, which picks the next entry of {@link RETRY_DELAYS_MS}. */
  let failures = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let version = 0;
  let disposed = false;
  /** The target the derived pages answer; undefined before the first read. */
  let served: Locale | null | undefined;

  const changed = (): void => {
    version++;
    deps.onChange();
  };

  const stopRetry = (): void => {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  };

  /** Lets the reads queue again; the rebuilt views order what is still missing. */
  const retry = (): void => {
    stopRetry();
    if (disposed || !unavailable) return;
    unavailable = false;
    changed();
  };

  const failed = (): void => {
    // A dead engine rejects every batch behind the failed one; they are one failure.
    if (unavailable) return;
    unavailable = true;
    const delay = RETRY_DELAYS_MS[failures];
    failures++;
    if (delay !== undefined) retryTimer = setTimeout(retry, delay);
    changed();
  };

  const onOnline = (): void => {
    failures = 0;
    retry();
  };
  // A harness may run without a window, or with one too bare to subscribe on.
  const online =
    typeof window === 'undefined' || typeof window.addEventListener !== 'function' ? null : window;
  online?.addEventListener('online', onOnline);

  const targetOf = (): Locale | null => {
    const to = deps.target();
    if (served === to) return to;
    const first = served === undefined;
    // Publish the target first: `onChange` may rebuild a view, which reads through here again.
    served = to;
    if (first) return to;
    queued.clear();
    for (const drop of drops) drop();
    // A new choice is worth a fresh attempt at once.
    failures = 0;
    stopRetry();
    unavailable = false;
    changed();
    return to;
  };

  const flush = (): void => {
    const to = targetOf();
    const batch = [...queued];
    queued.clear();
    if (disposed || unavailable || to === null) return;
    // One engine call per source language: a map's goal strings may read in another than its pages.
    for (const from of new Set(batch.map(([, entry]) => entry.from))) {
      const entries = batch.filter(([, entry]) => entry.from === from);
      for (const [key] of entries) inflight.add(key);
      deps.translator
        .translate(
          entries.map(([, entry]) => entry.text),
          from,
          to,
        )
        .then(
          (translated) => {
            for (const [index, [key, entry]] of entries.entries()) {
              inflight.delete(key);
              const text = translated[index] ?? '';
              // An empty answer would blank the paragraph; the original stays.
              done.set(key, text.trim() === '' ? entry.text : text);
            }
            if (disposed) return;
            failures = 0;
            stopRetry();
            unavailable = false;
            changed();
          },
          () => {
            for (const [key] of entries) inflight.delete(key);
            // A failure for a target the reader already left says nothing about the one they read now.
            if (!disposed && to === served) failed();
          },
        );
    }
  };

  /** `text` in `to` once it landed; until then the original, ordered on its first read. */
  const read = (from: MapTextLanguage, text: string, to: Locale): string => {
    const key = keyOf(to, from, text);
    const known = done.get(key);
    if (known !== undefined) return known;
    if (disposed || unavailable || queued.has(key) || inflight.has(key)) return text;
    queued.set(key, { from, text });
    queueMicrotask(flush);
    return text;
  };

  /**
   * The language to translate a text in `lang` from, or null when it stays as authored: no target,
   * a text the reader's own fallbacks answered (Simplified Chinese for a Traditional reader), or a
   * pair without a pinned model.
   */
  const sourceOf = (lang: string | null, to: Locale | null): MapTextLanguage | null => {
    const from = lang ?? deps.language();
    if (to === null || !isLanguage(from) || !readsForeign(from, to)) return null;
    return translateRoute(from, to) === null ? null : from;
  };

  const text = (found: LocalizedMapString): string => {
    const to = targetOf();
    const from = sourceOf(found.lang, to);
    if (to === null || from === null) return found.text;
    // The author's leading mark names a goal's emphasis; only the words go to the engine.
    if (found.text.startsWith(GOAL_EMPHASIS_MARK)) {
      const words = found.text.slice(GOAL_EMPHASIS_MARK.length).trim();
      return words === '' ? found.text : GOAL_EMPHASIS_MARK + read(from, words, to);
    }
    return read(from, found.text, to);
  };

  return {
    version: () => version,
    unavailable: () => unavailable,
    retarget: () => {
      targetOf();
    },
    text,
    reader: (base) => {
      /** Translated pages by their source blocks, kept once every text of the page has landed. */
      const pages = new Map<readonly HypertextBlock[], MissionPage>();
      drops.push(() => pages.clear());
      return {
        page(page) {
          const found = base.page(page);
          const to = targetOf();
          const from = sourceOf(found.lang, to);
          if (to === null || from === null) return found;
          const cached = pages.get(found.blocks);
          if (cached !== undefined) return cached;
          // The fallback page (null) is headed by the map's name, which stays as authored.
          const title = page === null || found.title === '' ? found.title : read(from, found.title, to);
          const blocks = found.blocks.map((block) => {
            const original = textOfBlock(block);
            return original === null ? block : { ...block, text: read(from, original, to) };
          });
          const translated: MissionPage = { ...found, title, blocks, proseLang: bcp47Tag(to) };
          const landed = [found.title, ...found.blocks.map(textOfBlock)].every(
            (original, index) =>
              original === null ||
              original === '' ||
              (index === 0 && page === null) ||
              done.has(keyOf(to, from, original)),
          );
          if (landed) pages.set(found.blocks, translated);
          return translated;
        },
        goals: () => base.goals(),
        missionName: base.missionName,
      };
    },
    dispose() {
      disposed = true;
      stopRetry();
      online?.removeEventListener('online', onOnline);
      queued.clear();
    },
  };
}
