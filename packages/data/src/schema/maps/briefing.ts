import { MAP_TEXT_LANGUAGES, type MapTextLanguage } from './strings.js';

/** `<onscreencallback:2000,a,_>` speaks clip `a` of the page's language (readable `.hlt` pages and
 *  the shipped per-map `sfx/` folders). */
const BRIEFING_VOICE_CALLBACK = 2000;

/** One spoken line a briefing page names: the page's language and the clip number. */
export interface BriefingVoice {
  readonly lang: MapTextLanguage;
  readonly id: number;
}

const isMapTextLanguage = (lang: string): lang is MapTextLanguage =>
  (MAP_TEXT_LANGUAGES as readonly string[]).includes(lang);

/** The clip a callback speaks, or null for another callback kind or a clip number no file can be named
 *  by. */
export function callbackClip([kind, id]: readonly [number, number, number]): number | null {
  return kind === BRIEFING_VOICE_CALLBACK && Number.isSafeInteger(id) && id >= 0 ? id : null;
}

/** The callback that speaks clip `clip` in the page's language. */
export function voiceCallback(clip: number): [number, number, number] {
  return [BRIEFING_VOICE_CALLBACK, clip, 0];
}

/** The clip a callback speaks in `lang`, or null for another callback kind or language, or a clip
 *  number no file can be named by. */
export function callbackVoice(
  lang: string | null,
  args: readonly [number, number, number],
): BriefingVoice | null {
  const id = callbackClip(args);
  if (id === null || lang === null || !isMapTextLanguage(lang)) return null;
  return { lang, id };
}

/** A clip's key among a map's recordings: its language and number. */
export function briefingVoiceKey({ lang, id }: BriefingVoice): string {
  return `${lang}:${id}`;
}
