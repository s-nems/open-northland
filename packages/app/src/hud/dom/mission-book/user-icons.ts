import { type HypertextUserIcon, iconSubject } from '@open-northland/data';
import type { MapViewTarget } from '@open-northland/render';

/**
 * What the mission book draws for one `<usericon>` (`iconSubject`): a map view, or a figure card, which
 * stays an empty card when nobody carries the id. A map view round a human nobody carries draws nothing.
 */

/** The icon bitmaps, as the original's mission window sizes them (design px): a map view's and a
 *  figure card's. */
export const VIEW_BITMAPS = { map: { w: 280, h: 220 }, card: { w: 50, h: 80 } } as const;
const { w: MAP_VIEW_W, h: MAP_VIEW_H } = VIEW_BITMAPS.map;
const { w: FIGURE_CARD_W, h: FIGURE_CARD_H } = VIEW_BITMAPS.card;
/** The card draws its human's feet this far above its bottom edge, centred across it. */
const FIGURE_FEET_ABOVE_BOTTOM = 20;
/** The map around a human centres this far above its feet (world px). */
const HUMAN_VIEW_RAISE = 25;
/** The card's fill, RGB (196, 192, 159). */
export const FIGURE_CARD_FILL = 0xc4c09f;

/** One icon's box on the page (design px) and the world view drawn into it. */
export interface UserIconBox {
  readonly w: number;
  readonly h: number;
  /** Null for a card whose human is gone: the box shows its fill alone. */
  readonly target: MapViewTarget | null;
  /** Where the target point lands, from the box's top-left (design px). */
  readonly focusX: number;
  readonly focusY: number;
  /** Set when the target draws alone over this fill instead of with the world around it. */
  readonly soloFill?: number;
}

/** The entity of the first human stamped with a mission id, or null when none carries it. */
export type MissionHumanLookup = (missionId: number) => number | null;

export function userIconBox(icon: HypertextUserIcon, missionHuman: MissionHumanLookup): UserIconBox | null {
  const subject = iconSubject(icon);
  if (subject === null) return null;
  if (subject.kind === 'node') {
    return {
      w: MAP_VIEW_W,
      h: MAP_VIEW_H,
      target: { kind: 'node', hx: subject.hx, hy: subject.hy },
      focusX: MAP_VIEW_W / 2,
      focusY: MAP_VIEW_H / 2,
    };
  }
  const ref = missionHuman(subject.id);
  if (subject.kind === 'person') {
    if (ref === null) return null;
    return {
      w: MAP_VIEW_W,
      h: MAP_VIEW_H,
      target: { kind: 'entity', ref },
      focusX: MAP_VIEW_W / 2,
      focusY: MAP_VIEW_H / 2 + HUMAN_VIEW_RAISE,
    };
  }
  return {
    w: FIGURE_CARD_W,
    h: FIGURE_CARD_H,
    target: ref === null ? null : { kind: 'entity', ref },
    focusX: FIGURE_CARD_W / 2,
    focusY: FIGURE_CARD_H - FIGURE_FEET_ABOVE_BOTTOM,
    soloFill: FIGURE_CARD_FILL,
  };
}
