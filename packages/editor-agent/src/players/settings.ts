import { jsonFingerprint } from '@open-northland/data';
import type { EditableMeta, MapScopeModel } from '@open-northland/editor/model';
import { boxCoversWholeMap, ETAG_LENGTH, etagOf, WHOLE_MAP } from '../script/index.js';

/** The id of the main map's mode, which the meta document holds. */
export const MODE_ID = 'mode';

/** The start's lists the agent writes whole. */
export const START_LISTS = ['papers', 'bans', 'weather'] as const;
export type StartList = (typeof START_LISTS)[number];

export const isStartList = (name: string): name is StartList => START_LISTS.some((each) => each === name);

/** The etag of the mode or a start list: of its object, or of an absent mode. */
export function settingEtag(value: object | undefined): string {
  return value === undefined ? jsonFingerprint(null).slice(0, ETAG_LENGTH) : etagOf(value);
}

/** The main map's mode with its etag and value, or none with the etag a replace that sets one takes. */
export function modeLine(meta: EditableMeta): string {
  const { mode } = meta.listing;
  const etag = settingEtag(mode);
  return mode === undefined ? `none | etag ${etag}` : `etag ${etag} | ${JSON.stringify(mode)}`;
}

/** One line per list of the start: its etag and its rows as a replace writes them. */
export function startLines(scope: MapScopeModel): string[] {
  return START_LISTS.map((list) => {
    const rows = scope.script.start[list];
    return `${list}: ${rows.length} | etag ${settingEtag(rows)} | ${JSON.stringify(rows)}${wholeMapRows(list, scope)}`;
  });
}

/** ` | rows 0, 2 cover the whole map`: the weather rows whose box reaches past every edge, as converted
 *  maps store "everywhere". */
function wholeMapRows(list: (typeof START_LISTS)[number], scope: MapScopeModel): string {
  if (list !== 'weather') return '';
  const whole = scope.script.start.weather.flatMap((row, at) =>
    boxCoversWholeMap(row.min, row.max, scope) ? [at] : [],
  );
  if (whole.length === 0) return '';
  return ` | ${whole.length === 1 ? 'row' : 'rows'} ${whole.join(', ')} ${whole.length === 1 ? 'covers' : 'cover'} the ${WHOLE_MAP}`;
}
