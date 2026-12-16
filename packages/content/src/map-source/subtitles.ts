import { ASSET_MAX_BYTES } from '@open-northland/map-format';

/** A WebVTT file's first line: `WEBVTT` alone, or followed by a space or tab and a header text
 *  (W3C WebVTT, "WebVTT file body"). A byte order mark before it is refused, as the format stores none. */
const FIRST_LINE = /^WEBVTT(?:$|[ \t\r\n])/;

/** Whether a stored subtitles file is one the film player may read: within the format's cap, opening
 *  as WebVTT does, and UTF-8 throughout. The cap bounds its cues: the player's parser reads each block
 *  once, so no count of them is checked. */
export function readableSubtitles(bytes: Uint8Array): boolean {
  if (bytes.byteLength > ASSET_MAX_BYTES['text/vtt']) return false;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return false;
  }
  return FIRST_LINE.test(text);
}
