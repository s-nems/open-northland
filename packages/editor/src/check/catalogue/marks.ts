import type { MapModel, MapScopeModel } from '../../model/index.js';
import type { Check } from '../checker.js';
import { finding, MAP_SUBJECT } from './finding.js';

type Mark = MapModel['editor']['intended'][number];

/** Whether `mark`'s target names something the map has: the map of its scope, a seat, a cell of the
 *  scope's terrain, an id the scope's documents declare, or a listed asset. */
function marksSomething(model: MapModel, mark: Mark): boolean {
  const scope: MapScopeModel | undefined =
    mark.subMap === undefined ? model.main : model.subMaps.get(mark.subMap);
  if (scope === undefined) return false;
  const { target } = mark;
  switch (target.kind) {
    case 'map':
    case 'seat':
      return true;
    case 'cell':
      return target.cell < scope.terrain.width * scope.terrain.height;
    case 'asset':
      return model.meta.assets.some((asset) => asset.id === target.asset);
    case 'id': {
      const { script, strings, briefing } = scope;
      const rules = script.folders.flatMap((folder) => folder.rules);
      const held = [
        script.places,
        script.groups,
        script.units,
        script.folders,
        rules,
        script.tributes,
        script.signals,
      ];
      return (
        held.some((list) => list.some((each) => each.id === target.id)) ||
        target.id in strings.texts ||
        briefing.pages.some((page) => page.id === target.id)
      );
    }
  }
}

/** The „Tak ma być” marks of the editor's document about something the map no longer has, which mark
 *  nothing: one row of them, which a save clears. */
export const staleMarks: Check<MapModel> = {
  ids: ['check.staleMark'],
  run: (model) =>
    model.editor.intended
      .filter((mark) => !marksSomething(model, mark))
      .map(() => finding(model, 'check.staleMark', MAP_SUBJECT, { key: 'check.staleMark' }, null)),
};
