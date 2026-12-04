import type { MapScopeModel } from '@open-northland/editor/model';
import { headquartersOf } from '@open-northland/editor/players';
import type { EditorMessages } from '../../i18n/editor/index.js';
import type { ShellWorld } from '../shell/index.js';
import type { ObjectsContent } from '../stages/objects/stage.js';
import type { PlayerChoices } from '../units/choices.js';
import type { ShownWorld } from './drawn-world.js';
import { createHexNames } from './hex-names.js';
import type { MapScene } from './scene.js';

export interface ShellWorldDeps
  extends Pick<MapScene, 'hexNaming' | 'ownerColour'>,
    Pick<ObjectsContent, 'graphicLabel'>,
    Pick<PlayerChoices, 'isHeadquarters'> {
  /** The main map or the sub-map the view shows. */
  readonly scope: MapScopeModel;
  readonly words: EditorMessages;
}

/** The world the view shows as the shell reads it: its facts of every node, their names, and the starts
 *  of the players in the match. */
export function shellWorldOf(shown: ShownWorld, deps: ShellWorldDeps): ShellWorld {
  const { script } = deps.scope;
  return {
    snapshot: shown.snapshot,
    hexes: shown.world.hexes,
    groundEdges: shown.world.groundEdges,
    hexNames: createHexNames({
      ...deps.hexNaming(shown),
      words: deps.words,
      graphicLabel: deps.graphicLabel,
    }),
    minimapObjects: shown.world.minimapObjects,
    // A closed player is not in the match, so its start is not either.
    starts: script.seats.flatMap((entry) => {
      const headquarters = headquartersOf(script.units, entry.seat, deps.isHeadquarters);
      return entry.control === 'none' || headquarters === undefined
        ? []
        : [
            {
              seat: entry.seat,
              hx: headquarters.hx,
              hy: headquarters.hy,
              colour: deps.ownerColour(entry.seat),
            },
          ];
    }),
  };
}
