import { parseSubtitles, type SubtitleCue } from '@open-northland/client-shell/film/subtitles';
import type { Language } from '@open-northland/data';
import { ASSET_MAX_BYTES } from '@open-northland/map-format';

/** The most bytes a subtitles upload is read from, an editor design value: an SRT of a film at its
 *  cap is a small part of it, and the stored file holds at most `ASSET_MAX_BYTES['text/vtt']`. */
export const MAX_SUBTITLES_UPLOAD_BYTES = 2 * 1024 * 1024;
const MAX_STORED_BYTES = ASSET_MAX_BYTES['text/vtt'];

/** The code page an SRT written in `language` is most often saved in when it is not UTF-8: the Windows
 *  code page of a European language, GB 18030 for Simplified and Big5 for Traditional Chinese. */
const LEGACY_ENCODINGS: Readonly<Record<Language, string>> = {
  pol: 'windows-1250',
  eng: 'windows-1252',
  ger: 'windows-1252',
  ita: 'windows-1252',
  rus: 'windows-1251',
  chs: 'gb18030',
  cht: 'big5',
};

/** Why a file gives no subtitles: it is empty, larger than subtitles get, or holds no timed line. */
export type SubtitlesRefusal =
  | { readonly kind: 'empty' }
  | { readonly kind: 'tooBig'; readonly bytes: number; readonly max: number }
  | { readonly kind: 'noLines' };

export type SubtitlesOutcome =
  | { readonly kind: 'converted'; readonly vtt: Uint8Array; readonly cues: number }
  | { readonly kind: 'refused'; readonly refusal: SubtitlesRefusal };

const UTF8_BOM = [0xef, 0xbb, 0xbf];
const UTF16LE_BOM = [0xff, 0xfe];
const UTF16BE_BOM = [0xfe, 0xff];
const startsWith = (bytes: Uint8Array, mark: readonly number[]) =>
  mark.every((byte, at) => bytes[at] === byte);

/** The text of a subtitles file: its byte order mark's encoding, else UTF-8 where the bytes are valid
 *  UTF-8, else the legacy code page of `language`. */
export function subtitlesText(bytes: Uint8Array, language: Language): string {
  if (startsWith(bytes, UTF16LE_BOM)) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (startsWith(bytes, UTF16BE_BOM)) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const body = startsWith(bytes, UTF8_BOM) ? bytes.subarray(UTF8_BOM.length) : bytes;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    return new TextDecoder(LEGACY_ENCODINGS[language]).decode(body);
  }
}

const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
const two = (value: number) => String(value).padStart(2, '0');

/** `seconds` as a WebVTT timestamp with hours, `hh:mm:ss.ttt`. */
function timestamp(seconds: number): string {
  const ms = Math.round(seconds * MS_PER_SECOND);
  const whole = Math.floor(ms / MS_PER_SECOND);
  const hours = Math.floor(whole / SECONDS_PER_HOUR);
  const minutes = Math.floor((whole % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  return `${two(hours)}:${two(minutes)}:${two(whole % SECONDS_PER_MINUTE)}.${String(ms % MS_PER_SECOND).padStart(3, '0')}`;
}

const TIMING = /^\s*[\d:]+[,.]\d+\s*-->/;

/** `text` with an empty line before every cue, as the parser needs: some tools leave it out or write
 *  spaces in it. A number right before a cue's times is that cue's index. */
function separatedCues(text: string): string {
  const out: string[] = [];
  let timed = false;
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (line.trim() === '') {
      // A line of spaces inside a cue is no end of it.
      if (line !== '' && timed) continue;
      timed = false;
      out.push('');
      continue;
    }
    if (TIMING.test(line)) {
      if (timed) {
        const index = /^\s*\d+\s*$/.test(out.at(-1) ?? '') ? out.splice(-1) : [];
        out.push('', ...index);
      }
      timed = true;
    }
    out.push(line);
  }
  return out.join('\n');
}

/** A cue's words as WebVTT cue text: the characters markup reads escaped, no empty line, and none of
 *  the `{\an8}` style codes some tools write into an SRT. */
function cueText(text: string): string {
  return text
    .replace(/\{\\[^}\n]*\}/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
    .join('\n');
}

/** `cues` as the WebVTT the map stores, and how many cues it keeps: the header, then each cue with a
 *  later end than start as its times and plain lines, nothing else. */
export function storedSubtitles(cues: readonly SubtitleCue[]): {
  readonly text: string;
  readonly cues: number;
} {
  const blocks = cues.flatMap((cue) => {
    const text = cueText(cue.text);
    if (text === '' || !(cue.end > cue.start)) return [];
    return [`${timestamp(cue.start)} --> ${timestamp(cue.end)}\n${text}`];
  });
  return { text: ['WEBVTT', ...blocks].join('\n\n').concat('\n'), cues: blocks.length };
}

/**
 * Subtitles in `language` as the map stores them, from an SRT or WebVTT file: decoded as
 * {@link subtitlesText} reads it, its cues read by the player's own parser, written as
 * {@link storedSubtitles}. Refused when no timed line is left or the result passes the cap.
 */
export function convertSubtitles(bytes: Uint8Array, language: Language): SubtitlesOutcome {
  if (bytes.length === 0) return { kind: 'refused', refusal: { kind: 'empty' } };
  if (bytes.length > MAX_SUBTITLES_UPLOAD_BYTES) {
    return {
      kind: 'refused',
      refusal: { kind: 'tooBig', bytes: bytes.length, max: MAX_SUBTITLES_UPLOAD_BYTES },
    };
  }
  const { text, cues } = storedSubtitles(parseSubtitles(separatedCues(subtitlesText(bytes, language))));
  if (cues === 0) return { kind: 'refused', refusal: { kind: 'noLines' } };
  const vtt = new TextEncoder().encode(text);
  if (vtt.length > MAX_STORED_BYTES) {
    return { kind: 'refused', refusal: { kind: 'tooBig', bytes: vtt.length, max: MAX_STORED_BYTES } };
  }
  return { kind: 'converted', vtt, cues };
}
