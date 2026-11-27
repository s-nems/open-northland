import { clipText } from '@open-northland/data/map-format';
import type { CellSize, SideRefusal } from '@open-northland/editor/model';
import type { MapKind } from '@open-northland/editor/players';
import { EDITOR_PARAM } from '../../../view/editor-address.js';
import { formatSearch } from '../../../view/params.js';
import { readSide } from '../controls/side.js';
import { withoutHiddenCharacters } from '../shell/map-text.js';
import { OFFERED_NAME_CHARS } from '../stages/texts/map-tab.js';

/** What „Nowa mapa” makes: the kind, the size in cells, the one ground and the name, empty for the
 *  default one. */
export interface NewMapRequest {
  readonly kind: MapKind;
  readonly size: CellSize;
  readonly ground: string;
  readonly name: string;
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

/** The `?new=` value naming the kind of the new map `?editor` opens; the other parameters name the
 *  rest of the request. A first save drops all of them. */
export const NEW_MAP_PARAM = 'new';
const WIDTH_PARAM = 'width';
const HEIGHT_PARAM = 'height';
const GROUND_PARAM = 'ground';
const NAME_PARAM = 'name';
export const NEW_MAP_PARAMS = [NEW_MAP_PARAM, WIDTH_PARAM, HEIGHT_PARAM, GROUND_PARAM, NAME_PARAM] as const;

const KINDS: readonly MapKind[] = ['skirmish', 'scenario'];

/** A new map's name as its field takes it: without hidden characters, trimmed and cut to what the
 *  editor offers. */
export function typedName(typed: string): string {
  return clipText(withoutHiddenCharacters(typed).trim(), OFFERED_NAME_CHARS).trim();
}

/** The search that opens `request` in the editor, beside the parameters `carried` keeps. */
export function newMapSearch(request: NewMapRequest, carried: URLSearchParams): string {
  const search = new URLSearchParams(carried);
  search.set(EDITOR_PARAM, '');
  search.set(NEW_MAP_PARAM, request.kind);
  search.set(WIDTH_PARAM, String(request.size.width));
  search.set(HEIGHT_PARAM, String(request.size.height));
  search.set(GROUND_PARAM, request.ground);
  if (request.name !== '') search.set(NAME_PARAM, request.name);
  return formatSearch(search);
}

/** Why an address names no new map the editor makes: a kind it lacks, a side it refuses, or a ground
 *  none of `grounds`. */
export type NewMapRefusal =
  | { readonly refused: 'kind' }
  | { readonly refused: 'side'; readonly why: SideRefusal }
  | { readonly refused: 'ground' };

/**
 * The new map `params` asks for, or null where they ask for none. Every part is read as a link may
 * carry anything: the kind is one of the two, each side a whole number the editor takes, the ground one
 * of `grounds`; a missing side or ground takes the default, and the name is cleaned as its field
 * takes it.
 */
export function readNewMapRequest(
  params: URLSearchParams,
  grounds: readonly string[],
): NewMapRequest | NewMapRefusal | null {
  const kind = params.get(NEW_MAP_PARAM);
  if (kind === null) return null;
  const known = KINDS.find((each) => each === kind);
  if (known === undefined) return { refused: 'kind' };
  const sides = [params.get(WIDTH_PARAM), params.get(HEIGHT_PARAM)].map((typed) =>
    readSide(typed ?? String(DEFAULT_SIDE)),
  );
  const [width, height] = sides;
  if (width === undefined || height === undefined) return { refused: 'kind' };
  if ('refused' in width) return { refused: 'side', why: width.refused };
  if ('refused' in height) return { refused: 'side', why: height.refused };
  const ground = params.get(GROUND_PARAM) ?? DEFAULT_GROUND;
  if (!grounds.includes(ground)) return { refused: 'ground' };
  const name = typedName(params.get(NAME_PARAM) ?? '');
  return { kind: known, size: { width: width.side, height: height.side }, ground, name };
}
