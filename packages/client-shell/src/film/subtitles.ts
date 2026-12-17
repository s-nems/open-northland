import type { MapTextLanguage } from '@open-northland/data';

/** One subtitle line shown for its language; `text` may hold several source lines joined by newlines. */
export interface SubtitleCue {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** A subtitle track the player loads and shows, named by the language it displays. */
export interface SubtitleTrack {
  readonly language: MapTextLanguage;
  /** The track's SRT or WebVTT text; a rejection leaves the track out. */
  readonly text: (signal: AbortSignal) => Promise<string>;
}

/** The tracks in the viewer's preference order, and whether they start shown. */
export interface FilmSubtitles {
  readonly tracks: readonly SubtitleTrack[];
  readonly visible: boolean;
}

/** `[hh:]mm:ss.ttt`, with a comma before the milliseconds in SRT. */
const TIME = /^(?:(\d+):)?(\d{2}):(\d{2})[,.](\d{1,3})$/;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;

function parseTime(code: string): number | undefined {
  const match = TIME.exec(code.trim());
  if (match === null) return undefined;
  const hours = Number(match[1] ?? '0');
  const minutes = Number(match[2] ?? '0');
  const seconds = Number(match[3] ?? '0');
  const millis = Number((match[4] ?? '0').padEnd(3, '0'));
  return hours * SECONDS_PER_HOUR + minutes * SECONDS_PER_MINUTE + seconds + millis / 1000;
}

const ESCAPES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': '\u00a0',
  '&lrm;': '\u200e',
  '&rlm;': '\u200f',
};

/** Cue markup (`<i>`, `<v Name>`, inline times) is dropped and WebVTT's escapes read as their characters. */
function plainText(payload: string): string {
  return payload
    .replace(/<[^>\n]*>/g, '')
    .replace(/&(?:amp|lt|gt|nbsp|lrm|rlm);/g, (code) => ESCAPES[code] ?? code);
}

/** A WebVTT header, NOTE, STYLE or REGION block: none of them shows. */
function isWebVttBlock(firstLine: string): boolean {
  return /^(?:\uFEFF?WEBVTT|NOTE|STYLE|REGION)(?:[ \t]|$)/.test(firstLine);
}

/**
 * Parses an SRT or WebVTT document into cues ordered by start. A cue may open with an index or an
 * identifier; settings after the end time are ignored; malformed blocks and stray lines are skipped.
 */
export function parseSubtitles(text: string): readonly SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  for (const block of text.split(/(?:\r?\n){2,}/)) {
    const lines = block.split(/\r?\n/).filter((line) => line.trim() !== '');
    const first = lines[0];
    if (first === undefined || isWebVttBlock(first)) continue;
    const timing = lines.findIndex((line) => line.includes('-->'));
    // Only an index or identifier line may stand before the timing.
    if (timing < 0 || timing > 1) continue;
    const [from, to] = (lines[timing] ?? '').split('-->');
    const start = from === undefined ? undefined : parseTime(from);
    const end = to === undefined ? undefined : parseTime(to.trim().split(/[ \t]/)[0] ?? '');
    if (start === undefined || end === undefined) continue;
    const payload = plainText(lines.slice(timing + 1).join('\n'));
    if (payload.trim() === '') continue;
    cues.push({ start, end, text: payload });
  }
  cues.sort((a, b) => a.start - b.start);
  return cues;
}

/** The cue active at `time`, or undefined. `cues` must be start-sorted; overlaps resolve to the last
 *  start. */
export function activeCue(cues: readonly SubtitleCue[], time: number): SubtitleCue | undefined {
  let lo = 0;
  let hi = cues.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const cue = cues[mid];
    if (cue === undefined) break;
    if (cue.start <= time) {
      at = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  for (let i = at; i >= 0; i--) {
    const cue = cues[i];
    if (cue === undefined) break;
    if (cue.start > time) break;
    if (time < cue.end) return cue;
  }
  return undefined;
}
