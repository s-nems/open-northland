import { type ContextFactory, webAudioContextFactory } from '@open-northland/audio';
import { diag } from '@open-northland/platform/log';

/** Creating an audio context opens the output device synchronously, which has blocked the main thread
 *  for seconds on some Windows machines. A creation this slow is logged, so a freeze report names it
 *  even without a stack. */
const SLOW_AUDIO_CONTEXT_MS = 500;

/** An audio context, logging a call that took {@link SLOW_AUDIO_CONTEXT_MS} or longer. */
export const timedAudioContext: ContextFactory = () => {
  const startMs = performance.now();
  const ctx = webAudioContextFactory();
  const ms = Math.round(performance.now() - startMs);
  if (ms >= SLOW_AUDIO_CONTEXT_MS) {
    diag.warn('audio', `audio context took ${ms} ms to create`, {
      ms,
      sampleRate: ctx?.sampleRate ?? null,
      baseLatency: ctx?.baseLatency ?? null,
    });
  }
  return ctx;
};
