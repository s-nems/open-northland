import { parseSubtitles } from '@open-northland/client-shell/film/subtitles';
import { describe, expect, it } from 'vitest';
import { convertSubtitles, subtitlesText } from '../../src/uploads/subtitles.js';

const SRT = [
  '1',
  '00:00:01,000 --> 00:00:02,500',
  'Zażółć <i>gęślą</i> jaźń',
  '',
  '2',
  '00:00:03,000 --> 00:00:04,000',
  'Fish & chips: 3 < 5',
  'second line',
  '',
].join('\r\n');

const utf8 = (text: string) => new TextEncoder().encode(text);
const stored = (bytes: Uint8Array) => {
  const outcome = convertSubtitles(bytes, 'pol');
  if (outcome.kind !== 'converted') throw new Error(`refused: ${outcome.refusal.kind}`);
  return new TextDecoder().decode(outcome.vtt);
};

describe('subtitles an author uploads', () => {
  it('are stored as plain WebVTT cues the player reads back as the SRT said them', () => {
    const vtt = stored(utf8(SRT));
    expect(vtt).toBe(
      [
        'WEBVTT',
        '',
        '00:00:01.000 --> 00:00:02.500',
        'Zażółć gęślą jaźń',
        '',
        '00:00:03.000 --> 00:00:04.000',
        'Fish &amp; chips: 3 &lt; 5',
        'second line',
        '',
      ].join('\n'),
    );
    expect(parseSubtitles(vtt)).toEqual([
      { start: 1, end: 2.5, text: 'Zażółć gęślą jaźń' },
      { start: 3, end: 4, text: 'Fish & chips: 3 < 5\nsecond line' },
    ]);
  });

  it("read the language's legacy code page where the file is not UTF-8, and a byte order mark's encoding", () => {
    // „Zażółć” in Windows-1250 and „Привет” in Windows-1251.
    const polish = new Uint8Array([0x5a, 0x61, 0xbf, 0xf3, 0xb3, 0xe6]);
    expect(subtitlesText(polish, 'pol')).toBe('Zażółć');
    expect(subtitlesText(new Uint8Array([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]), 'rus')).toBe('Привет');
    expect(subtitlesText(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]), 'pol')).toBe('A');
    expect(subtitlesText(new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]), 'pol')).toBe('AB');
  });

  it('keep every cue of an SRT whose empty lines hold spaces or are missing, without its style codes', () => {
    const messy = [
      '1',
      '00:00:01,000 --> 00:00:02,000',
      '{\\an8}Hello',
      ' ',
      '2',
      '00:00:03,000 --> 00:00:04,000',
      'World',
      ' ',
      'of ships',
      '3',
      '00:00:05,000 --> 00:00:06,000',
      'Bye',
    ].join('\r\n');
    expect(parseSubtitles(stored(utf8(messy)))).toEqual([
      { start: 1, end: 2, text: 'Hello' },
      { start: 3, end: 4, text: 'World\nof ships' },
      { start: 5, end: 6, text: 'Bye' },
    ]);
    expect(parseSubtitles(stored(utf8('WEBVTT\n \n00:01.000 --> 00:02.000\nHi')))).toHaveLength(1);
  });

  it('are refused without a timed line, and when empty', () => {
    expect(convertSubtitles(utf8('just words\nno times\n'), 'eng')).toEqual({
      kind: 'refused',
      refusal: { kind: 'noLines' },
    });
    expect(convertSubtitles(new Uint8Array(), 'eng')).toEqual({
      kind: 'refused',
      refusal: { kind: 'empty' },
    });
  });
});
