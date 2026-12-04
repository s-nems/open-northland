import { jsonFingerprint } from '@open-northland/data';
import type { EditableMeta, MapScopeModel } from '@open-northland/editor/model';
import type { ScriptDocument } from '@open-northland/map-format';
import { boxCoversWholeMap, ETAG_LENGTH, etagOf, WHOLE_MAP } from '../script/index.js';

/** The modules the agent writes, as the editor's Mechaniki tab offers them: two of the script, and
 *  the mode, which the meta document holds for the main map. */
export const WRITTEN_MODULES = ['gearSchedule', 'deathDrops', 'mode'] as const;
export type WrittenModule = (typeof WRITTEN_MODULES)[number];
/** The module only a converted original holds, which the agent reads and never writes. */
export const SIEGE = 'siege';
/** The module that lives in the meta document, so only the main map has it. */
export const MODE = 'mode';

/** The start's lists the agent writes whole. */
export const START_LISTS = ['papers', 'bans', 'weather'] as const;
export type StartList = (typeof START_LISTS)[number];

export const isWrittenModule = (name: string): name is WrittenModule =>
  WRITTEN_MODULES.some((each) => each === name);
export const isStartList = (name: string): name is StartList => START_LISTS.some((each) => each === name);

/** What a module is read from: the scope's script and, for the mode, the meta document. */
export interface ModuleDocuments {
  readonly script: ScriptDocument;
  readonly meta: EditableMeta;
}

/** Module `name` as it stands, undefined while it is off. */
export function moduleValue(
  { script, meta }: ModuleDocuments,
  name: WrittenModule | typeof SIEGE,
): object | undefined {
  return name === MODE ? meta.listing.mode : script.modules[name];
}

/** The etag of a module or a start list: of its object, or of an absent module's off state. */
export function settingEtag(value: object | undefined): string {
  return value === undefined ? jsonFingerprint(null).slice(0, ETAG_LENGTH) : etagOf(value);
}

/** One line per module: on with its etag and value, or off with the etag a replace that switches it
 *  on takes. The mode is the main map's alone; the siege is read only. */
export function moduleLines(documents: ModuleDocuments, main: boolean): string[] {
  const lines = WRITTEN_MODULES.flatMap((name) => {
    if (name === MODE && !main) return [];
    const value = moduleValue(documents, name);
    const etag = settingEtag(value);
    return [
      value === undefined
        ? `${name}: off | etag ${etag}`
        : `${name}: on | etag ${etag} | ${JSON.stringify(value)}`,
    ];
  });
  if (documents.script.modules.siege !== undefined)
    lines.push(`${SIEGE}: on, a converted original's; read only, apply_edits does not write it`);
  return lines;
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
