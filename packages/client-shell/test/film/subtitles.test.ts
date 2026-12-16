import { describe, expect, it } from 'vitest';
import { activeCue, parseSubtitles } from '../../src/film/subtitles.js';

const SRT = `1
00:00:01,000 --> 00:00:03,500
First line.

2
00:00:04,000 --> 00:00:06,000
Second line, with a comma.

3
00:00:07.250 --> 00:00:08.000
Dot millis.
`;

describe('parseSubtitles', () => {
  it('reads SRT cues with their timeline and keeps source line breaks', () => {
    expect(parseSubtitles(SRT)).toEqual([
      { start: 1, end: 3.5, text: 'First line.' },
      { start: 4, end: 6, text: 'Second line, with a comma.' },
      { start: 7.25, end: 8, text: 'Dot millis.' },
    ]);
    expect(parseSubtitles('\n\n1\r\n00:00:00,000 --> 00:00:01,000\r\nTwo\r\nlines.\r\n\r\n')).toEqual([
      { start: 0, end: 1, text: 'Two\nlines.' },
    ]);
  });

  it('reads WebVTT: the header, NOTE and STYLE blocks show nothing, hours are optional, settings are ignored', () => {
    const vtt = [
      '\uFEFFWEBVTT - a film',
      '',
      'NOTE written from intro.srt',
      '--> not a cue',
      '',
      'STYLE',
      '::cue { color: gold }',
      '',
      'intro-1',
      '01:02.500 --> 01:04.000 align:start position:10%',
      '<v Narrator>Fish &amp; <i>chips</i> &lt;3</v>',
      '',
      '1:00:00.000 --> 1:00:01.000',
      'An hour in.',
    ].join('\n');
    expect(parseSubtitles(vtt)).toEqual([
      { start: 62.5, end: 64, text: 'Fish & chips <3' },
      { start: 3600, end: 3601, text: 'An hour in.' },
    ]);
  });

  it('drops malformed blocks without a timecode or text', () => {
    expect(parseSubtitles('00:00:00,000 --> 00:00:01,000\n')).toEqual([]);
    expect(parseSubtitles('just text\nwith no timecode\n')).toEqual([]);
    expect(parseSubtitles('1\n2\n00:00:00,000 --> 00:00:01,000\nToo late a timing.\n')).toEqual([]);
  });
});

describe('activeCue', () => {
  const cues = parseSubtitles(SRT);

  it('returns the cue spanning the time, and nothing before or after', () => {
    expect(activeCue(cues, 0)).toBeUndefined();
    expect(activeCue(cues, 2)).toEqual({ start: 1, end: 3.5, text: 'First line.' });
    expect(activeCue(cues, 3.5)).toBeUndefined();
    expect(activeCue(cues, 9)).toBeUndefined();
  });

  it('finds the last-starting cue on overlap', () => {
    const overlapping = [
      { start: 0, end: 10, text: 'wide' },
      { start: 5, end: 6, text: 'narrow' },
    ];
    expect(activeCue(overlapping, 5.5)).toEqual({ start: 5, end: 6, text: 'narrow' });
  });
});
