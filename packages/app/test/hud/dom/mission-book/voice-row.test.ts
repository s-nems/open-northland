import type { BookPage } from '@open-northland/world-view/mission-book/page-segments';
import { describe, expect, it } from 'vitest';
import { type BriefingVoicePlayer, chapterVoice } from '../../../../src/hud/dom/mission-book/voice-row.js';

function page(...callbacks: BookPage['callbacks']): BookPage {
  return { title: null, segments: [], callbacks, from: [], titleFrom: null };
}

function player(shipped: readonly number[]): BriefingVoicePlayer {
  return {
    has: (voice) => shipped.includes(voice.id),
    available: () => true,
    play: () => undefined,
    stop: () => undefined,
    toggle: () => undefined,
    seek: () => undefined,
    rate: () => 1,
    setRate: () => undefined,
    state: () => ({ voice: null, status: 'idle', positionS: 0, durationS: 0 }),
  };
}

describe('chapterVoice', () => {
  it('shows no player for a clip the map does not ship, a page in no map language or a silent book', () => {
    const voiced = page({ before: 0, args: [2000, 1, 0] });
    expect(chapterVoice(voiced, 'pol', player([2]))).toBeNull();
    expect(chapterVoice(voiced, null, player([1]))).toBeNull();
    expect(chapterVoice(voiced, 'pol', null)).toBeNull();
  });
});
