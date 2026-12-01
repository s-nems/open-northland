import type { HypertextUserIcon } from '../gui/hypertext.js';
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

/** What a briefing's `<onscreencallback:kind,a,b>` asks of the main view: kind 1000 centres it on
 *  half-cell node (a, b), 1001, 1002 and 1003 on the mean point of the humans, vehicles or houses
 *  stamped with mission id `a`. */
export type BriefingViewTarget =
  | { readonly kind: 'node'; readonly hx: number; readonly hy: number }
  | { readonly kind: 'group'; readonly group: 'human' | 'vehicle' | 'house'; readonly id: number };

const CENTRE_ON_NODE = 1000;
type CentredGroup = Extract<BriefingViewTarget, { kind: 'group' }>['group'];
const GROUP_CENTRES: Readonly<Record<CentredGroup, number>> = { human: 1001, vehicle: 1002, house: 1003 };
const CENTRED_GROUPS: readonly CentredGroup[] = ['human', 'vehicle', 'house'];
const CENTRE_ON_GROUP: ReadonlyMap<number, CentredGroup> = new Map(
  CENTRED_GROUPS.map((group) => [GROUP_CENTRES[group], group]),
);

/** The view a callback centres, or null for a kind that moves no view, as the voice callback, which
 *  still takes the pending slot. */
export function callbackView([kind, a, b]: readonly [number, number, number]): BriefingViewTarget | null {
  if (kind === CENTRE_ON_NODE) return { kind: 'node', hx: a, hy: b };
  const group = CENTRE_ON_GROUP.get(kind);
  return group === undefined ? null : { kind: 'group', group, id: a };
}

/** The callback that centres the main view on `target`, a group's unused number 0 as the original
 *  pages mostly hold it. */
export function viewCallback(target: BriefingViewTarget): [number, number, number] {
  return target.kind === 'node'
    ? [CENTRE_ON_NODE, target.hx, target.hy]
    : [GROUP_CENTRES[target.group], target.id, 0];
}

/** What a briefing's `<usericon:kind,a,b,_>` draws in the mission book: kind 1 the map round half-cell
 *  node (a, b), kind 2 the map round the first human stamped with mission id `a`, following him, and
 *  kind 0 that human alone on a portrait card. */
export type BriefingIconSubject =
  | { readonly kind: 'node'; readonly hx: number; readonly hy: number }
  | { readonly kind: 'person' | 'portrait'; readonly id: number };

const ICON_PORTRAIT = 0;
const ICON_MAP_AT_NODE = 1;
const ICON_MAP_AT_PERSON = 2;
/** A user icon the mission window draws nothing for, leaving its line empty: the one such icon the
 *  original pages hold. */
export const UNDRAWN_ICON: HypertextUserIcon = [36, 25, 0, 0];

/** The subject a user icon draws, or null for a kind the book draws nothing for. */
export function iconSubject([kind, a, b]: readonly [
  number,
  number,
  number,
  number,
]): BriefingIconSubject | null {
  if (kind === ICON_MAP_AT_NODE) return { kind: 'node', hx: a, hy: b };
  if (kind === ICON_MAP_AT_PERSON) return { kind: 'person', id: a };
  return kind === ICON_PORTRAIT ? { kind: 'portrait', id: a } : null;
}

/** The user icon that draws `subject`, its unused numbers 0 as the original pages hold them. */
export function subjectIcon(subject: BriefingIconSubject): [number, number, number, number] {
  if (subject.kind === 'node') return [ICON_MAP_AT_NODE, subject.hx, subject.hy, 0];
  return [subject.kind === 'person' ? ICON_MAP_AT_PERSON : ICON_PORTRAIT, subject.id, 0, 0];
}
