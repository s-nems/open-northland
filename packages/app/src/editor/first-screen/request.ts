import { type CellSize, MAP_SIDE, type SideRefusal } from '@open-northland/editor/model';
import type { MapKind } from '@open-northland/editor/players';
import type { GroundPlan } from '@open-northland/editor/terrain';
import { OFFERED_NAME_CHARS } from '@open-northland/editor/texts';
import { formatMessage } from '@open-northland/i18n';
import { clipText } from '@open-northland/map-format';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { typedMapName } from '../shell/map-text.js';

/** What „Nowa mapa” makes: the kind, the size in cells, the one ground and the name, empty for the
 *  default one; or the ground of the author's own picture, stretched over the size, in place of
 *  the one ground. */
export interface NewMapRequest {
  readonly kind: MapKind;
  readonly size: CellSize;
  readonly ground: string;
  readonly name: string;
  readonly picture?: GroundPlan;
}

/** The side of the size most shipped skirmishes have: 15 of their 45 maps are 250 x 250, measured over
 *  the content. */
export const DEFAULT_SIDE = 250;
/** The preset sizes „Nowa mapa” offers, by side; the small and the large one are editor design values a
 *  hundred cells either side of the default. */
export const SIZE_PRESETS = [
  { id: 'small', side: 150 },
  { id: 'medium', side: DEFAULT_SIDE },
  { id: 'large', side: 350 },
] as const;
export type SizePreset = (typeof SIZE_PRESETS)[number]['id'];

/** The ground most shipped skirmishes are made of: most of their vertices hold it, and 12 of the 45
 *  maps hold it more than any other ground, measured over the content. */
export const DEFAULT_GROUND = 'meadow green';
/** The grounds a new map may start as, one of each family the „Podłoże” palette groups, and deep water
 *  for a map of islands. Editor design values. */
export const NEW_MAP_GROUNDS = [
  DEFAULT_GROUND,
  'desertBrown 3x3',
  'sand 2x2',
  'snow buildable 2x2',
  'water 2x2',
] as const;
/** The kind „Nowa mapa” starts on: a skirmish needs no rules. An editor design value. */
export const DEFAULT_KIND: MapKind = 'skirmish';

/** A new map's name as its field takes it ({@link typedMapName}), cut to what the editor offers. */
export function typedName(typed: string): string {
  return clipText(typedMapName(typed), OFFERED_NAME_CHARS).trim();
}

/** Why a side field refuses `refused`, in the words the field's own line says it with. */
export function sideRefusalText(refused: SideRefusal, words: EditorMessages['terrain']['resize']): string {
  return formatMessage(words.refusals[refused], { least: MAP_SIDE.least, most: MAP_SIDE.most });
}
